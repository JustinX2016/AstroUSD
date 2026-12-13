package store

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	// MaxEvents bounds in-memory and snapshotted event history (preventing unbounded growth).
	MaxEvents = 10_000
)

// Store is the thread-safe persistence interface shared by indexer and monitors.
type Store interface {
	LastHeight() int64
	SetLastHeight(h int64) error
	SetBranches(branches []BranchOverview) error
	SetVaults(vaults []VaultView) error
	SetRateCurve(branchID string, bands []RedemptionQueueBand) error
	SetStabilityPools(pools []SPPoolView) error
	SetPSM(psm PSMState) error
	SetPoRHealth(health []PoRHealthView) error
	SetSolvency(solv SolvencySnapshot) error
	AppendEvents(evs []IndexedEvent) (int, error)

	Snapshot() StateSnapshot
	Branches() []BranchOverview
	Vaults(branchID, owner string, limit int) []VaultView
	RateCurve(branchID string) map[string][]RedemptionQueueBand
	StabilityPools(branchID string) []SPPoolView
	PSM() PSMState
	PoRHealth() []PoRHealthView
	Solvency() *SolvencySnapshot
	Events(eventType, pkgPath string, limit int) []IndexedEvent
}

// FileStore persists StateSnapshot atomically (snapshot.json) and appends
// indexed events to events.jsonl. When dir == "" it operates purely in memory.
type FileStore struct {
	mu         sync.RWMutex
	dir        string
	snap       StateSnapshot
	seenEvents map[string]struct{}
	now        func() time.Time
}

// NewMemoryStore creates an in-memory Store with no disk writes.
func NewMemoryStore() *FileStore {
	return &FileStore{
		snap:       emptySnapshot(),
		seenEvents: make(map[string]struct{}),
		now:        time.Now,
	}
}

// NewFileStore opens or initializes a persistent store in dir (0700 dir / 0600 files).
func NewFileStore(dir string) (*FileStore, error) {
	dir = strings.TrimSpace(dir)
	if dir == "" {
		return nil, errors.New("store: directory path required")
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, fmt.Errorf("store: mkdir %s: %w", dir, err)
	}
	fs := &FileStore{
		dir:        dir,
		snap:       emptySnapshot(),
		seenEvents: make(map[string]struct{}),
		now:        time.Now,
	}
	if err := fs.load(); err != nil {
		return nil, err
	}
	return fs, nil
}

func emptySnapshot() StateSnapshot {
	return StateSnapshot{
		Branches:       []BranchOverview{},
		Vaults:         []VaultView{},
		RateCurve:      map[string][]RedemptionQueueBand{},
		StabilityPools: []SPPoolView{},
		PSM:            PSMState{Assets: []PSMAssetView{}},
		PoRHealth:      []PoRHealthView{},
		Events:         []IndexedEvent{},
	}
}

func (s *FileStore) snapPath() string { return filepath.Join(s.dir, "snapshot.json") }
func (s *FileStore) logPath() string  { return filepath.Join(s.dir, "events.jsonl") }

func eventDedupKey(ev IndexedEvent) string {
	var b strings.Builder
	b.WriteString(strconv.FormatInt(ev.BlockHeight, 10))
	b.WriteByte('|')
	b.WriteString(strconv.Itoa(ev.EventIndex))
	b.WriteByte('|')
	b.WriteString(ev.PkgPath)
	b.WriteByte('|')
	b.WriteString(ev.Type)
	if len(ev.Attrs) > 0 {
		keys := make([]string, 0, len(ev.Attrs))
		for k := range ev.Attrs {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		for _, k := range keys {
			b.WriteByte('|')
			b.WriteString(k)
			b.WriteByte('=')
			b.WriteString(ev.Attrs[k])
		}
	}
	return b.String()
}

func (s *FileStore) normalizeLocked() {
	if s.snap.Branches == nil {
		s.snap.Branches = []BranchOverview{}
	}
	if s.snap.Vaults == nil {
		s.snap.Vaults = []VaultView{}
	}
	if s.snap.RateCurve == nil {
		s.snap.RateCurve = map[string][]RedemptionQueueBand{}
	}
	if s.snap.StabilityPools == nil {
		s.snap.StabilityPools = []SPPoolView{}
	}
	if s.snap.PSM.Assets == nil {
		s.snap.PSM.Assets = []PSMAssetView{}
	}
	if s.snap.PoRHealth == nil {
		s.snap.PoRHealth = []PoRHealthView{}
	}
	if s.snap.Events == nil {
		s.snap.Events = []IndexedEvent{}
	}
}

func (s *FileStore) load() error {
	raw, err := os.ReadFile(s.snapPath())
	if err == nil {
		if err := json.Unmarshal(raw, &s.snap); err != nil {
			return fmt.Errorf("store: decode snapshot: %w", err)
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	s.normalizeLocked()

	// Rebuild event dedup index from snapshot.
	deduped := make([]IndexedEvent, 0, len(s.snap.Events))
	for _, ev := range s.snap.Events {
		k := eventDedupKey(ev)
		if _, dup := s.seenEvents[k]; dup {
			continue
		}
		s.seenEvents[k] = struct{}{}
		deduped = append(deduped, ev)
	}
	s.snap.Events = deduped

	// Replay append-only JSONL event log.
	f, err := os.Open(s.logPath())
	if err == nil {
		defer f.Close()
		sc := bufio.NewScanner(f)
		sc.Buffer(make([]byte, 64*1024), 4*1024*1024)
		for sc.Scan() {
			line := strings.TrimSpace(sc.Text())
			if line == "" {
				continue
			}
			var ev IndexedEvent
			if json.Unmarshal([]byte(line), &ev) != nil {
				continue
			}
			k := eventDedupKey(ev)
			if _, dup := s.seenEvents[k]; dup {
				continue
			}
			s.seenEvents[k] = struct{}{}
			s.snap.Events = append(s.snap.Events, ev)
			if ev.BlockHeight > s.snap.LastHeight {
				s.snap.LastHeight = ev.BlockHeight
			}
		}
		if err := sc.Err(); err != nil {
			return fmt.Errorf("store: scan events log: %w", err)
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}

	if len(s.snap.Events) > MaxEvents {
		drop := len(s.snap.Events) - MaxEvents
		for i := 0; i < drop; i++ {
			delete(s.seenEvents, eventDedupKey(s.snap.Events[i]))
		}
		trimmed := make([]IndexedEvent, MaxEvents)
		copy(trimmed, s.snap.Events[drop:])
		s.snap.Events = trimmed
	}
	return nil
}

func (s *FileStore) saveSnapshotLocked() error {
	if s.dir == "" {
		return nil
	}
	raw, err := json.Marshal(s.snap)
	if err != nil {
		return err
	}
	f, err := os.CreateTemp(s.dir, "snapshot-*.tmp")
	if err != nil {
		return err
	}
	tmp := f.Name()
	closed := false
	committed := false
	defer func() {
		if !closed {
			_ = f.Close()
		}
		if !committed {
			_ = os.Remove(tmp)
		}
	}()
	if err := f.Chmod(0o600); err != nil {
		return err
	}
	if _, err := f.Write(raw); err != nil {
		return err
	}
	if err := f.Sync(); err != nil {
		return err
	}
	if err := f.Close(); err != nil {
		closed = true
		return err
	}
	closed = true
	if err := os.Rename(tmp, s.snapPath()); err != nil {
		return err
	}
	committed = true
	return nil
}

func (s *FileStore) appendEventLogLocked(evs []IndexedEvent) error {
	if s.dir == "" || len(evs) == 0 {
		return nil
	}
	f, err := os.OpenFile(s.logPath(), os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		return err
	}
	defer f.Close()
	for _, ev := range evs {
		raw, err := json.Marshal(ev)
		if err != nil {
			return err
		}
		if _, err := f.Write(append(raw, '\n')); err != nil {
			return err
		}
	}
	return f.Sync()
}

// LastHeight returns the highest processed block height.
func (s *FileStore) LastHeight() int64 {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.snap.LastHeight
}

// SetLastHeight advances the persisted height monotonically (rolls back on write error).
func (s *FileStore) SetLastHeight(h int64) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if h <= s.snap.LastHeight {
		return nil
	}
	prevH, prevAt := s.snap.LastHeight, s.snap.UpdatedAt
	s.snap.LastHeight = h
	s.snap.UpdatedAt = s.now().Unix()
	if err := s.saveSnapshotLocked(); err != nil {
		s.snap.LastHeight, s.snap.UpdatedAt = prevH, prevAt
		return err
	}
	return nil
}

// SetBranches replaces the stored branch overview list.
func (s *FileStore) SetBranches(branches []BranchOverview) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	cp := make([]BranchOverview, len(branches))
	copy(cp, branches)
	sort.Slice(cp, func(i, j int) bool { return cp[i].BranchID < cp[j].BranchID })
	prev, prevAt := s.snap.Branches, s.snap.UpdatedAt
	s.snap.Branches = cp
	s.snap.UpdatedAt = s.now().Unix()
	if err := s.saveSnapshotLocked(); err != nil {
		s.snap.Branches, s.snap.UpdatedAt = prev, prevAt
		return err
	}
	return nil
}

// SetVaults replaces the stored active vaults sorted by vault ID.
func (s *FileStore) SetVaults(vaults []VaultView) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	cp := make([]VaultView, len(vaults))
	copy(cp, vaults)
	sort.Slice(cp, func(i, j int) bool { return cp[i].ID < cp[j].ID })
	prev, prevAt := s.snap.Vaults, s.snap.UpdatedAt
	s.snap.Vaults = cp
	s.snap.UpdatedAt = s.now().Unix()
	if err := s.saveSnapshotLocked(); err != nil {
		s.snap.Vaults, s.snap.UpdatedAt = prev, prevAt
		return err
	}
	return nil
}

// SetRateCurve updates the sorted redemption queue bands for branchID.
func (s *FileStore) SetRateCurve(branchID string, bands []RedemptionQueueBand) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	cp := make([]RedemptionQueueBand, len(bands))
	copy(cp, bands)
	sort.Slice(cp, func(i, j int) bool { return cp[i].RateBps < cp[j].RateBps })
	prev, had := s.snap.RateCurve[branchID]
	prevAt := s.snap.UpdatedAt
	s.snap.RateCurve[branchID] = cp
	s.snap.UpdatedAt = s.now().Unix()
	if err := s.saveSnapshotLocked(); err != nil {
		if had {
			s.snap.RateCurve[branchID] = prev
		} else {
			delete(s.snap.RateCurve, branchID)
		}
		s.snap.UpdatedAt = prevAt
		return err
	}
	return nil
}

// SetStabilityPools replaces the stored per-branch stability pool states.
func (s *FileStore) SetStabilityPools(pools []SPPoolView) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	cp := make([]SPPoolView, len(pools))
	copy(cp, pools)
	sort.Slice(cp, func(i, j int) bool { return cp[i].BranchID < cp[j].BranchID })
	prev, prevAt := s.snap.StabilityPools, s.snap.UpdatedAt
	s.snap.StabilityPools = cp
	s.snap.UpdatedAt = s.now().Unix()
	if err := s.saveSnapshotLocked(); err != nil {
		s.snap.StabilityPools, s.snap.UpdatedAt = prev, prevAt
		return err
	}
	return nil
}

// SetPSM replaces the stored PSM state.
func (s *FileStore) SetPSM(psm PSMState) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	cp := PSMState{
		Paused:          psm.Paused,
		TotalMintedAusd: psm.TotalMintedAusd,
		AccruedFeesAusd: psm.AccruedFeesAusd,
		Assets:          make([]PSMAssetView, len(psm.Assets)),
	}
	copy(cp.Assets, psm.Assets)
	sort.Slice(cp.Assets, func(i, j int) bool { return cp.Assets[i].AssetID < cp.Assets[j].AssetID })
	prev, prevAt := s.snap.PSM, s.snap.UpdatedAt
	s.snap.PSM = cp
	s.snap.UpdatedAt = s.now().Unix()
	if err := s.saveSnapshotLocked(); err != nil {
		s.snap.PSM, s.snap.UpdatedAt = prev, prevAt
		return err
	}
	return nil
}

// SetPoRHealth replaces the stored PoR bridge health entries.
func (s *FileStore) SetPoRHealth(health []PoRHealthView) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	cp := make([]PoRHealthView, len(health))
	copy(cp, health)
	sort.Slice(cp, func(i, j int) bool { return cp[i].ReserveID < cp[j].ReserveID })
	prev, prevAt := s.snap.PoRHealth, s.snap.UpdatedAt
	s.snap.PoRHealth = cp
	s.snap.UpdatedAt = s.now().Unix()
	if err := s.saveSnapshotLocked(); err != nil {
		s.snap.PoRHealth, s.snap.UpdatedAt = prev, prevAt
		return err
	}
	return nil
}

// SetSolvency replaces the latest protocol solvency snapshot.
func (s *FileStore) SetSolvency(solv SolvencySnapshot) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	cp := cloneSolvency(&solv)
	prev, prevAt := s.snap.Solvency, s.snap.UpdatedAt
	s.snap.Solvency = cp
	s.snap.UpdatedAt = s.now().Unix()
	if err := s.saveSnapshotLocked(); err != nil {
		s.snap.Solvency, s.snap.UpdatedAt = prev, prevAt
		return err
	}
	return nil
}

// AppendEvents deduplicates, appends to events.jsonl, bounds history to MaxEvents,
// and persists snapshot.json (rolling back in-memory state if log write fails).
func (s *FileStore) AppendEvents(evs []IndexedEvent) (int, error) {
	if len(evs) == 0 {
		return 0, nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	fresh := make([]IndexedEvent, 0, len(evs))
	freshKeys := make([]string, 0, len(evs))
	batchSeen := make(map[string]struct{}, len(evs))
	for _, ev := range evs {
		cp := cloneEvent(ev)
		k := eventDedupKey(cp)
		if _, dup := s.seenEvents[k]; dup {
			continue
		}
		if _, dup := batchSeen[k]; dup {
			continue
		}
		batchSeen[k] = struct{}{}
		fresh = append(fresh, cp)
		freshKeys = append(freshKeys, k)
	}
	if len(fresh) == 0 {
		return 0, nil
	}
	if err := s.appendEventLogLocked(fresh); err != nil {
		return 0, err
	}
	prevEvents, prevAt := s.snap.Events, s.snap.UpdatedAt
	next := make([]IndexedEvent, 0, len(prevEvents)+len(fresh))
	next = append(next, prevEvents...)
	next = append(next, fresh...)
	var evicted []string
	if len(next) > MaxEvents {
		drop := len(next) - MaxEvents
		evicted = make([]string, drop)
		for i := 0; i < drop; i++ {
			evicted[i] = eventDedupKey(next[i])
		}
		trimmed := make([]IndexedEvent, MaxEvents)
		copy(trimmed, next[drop:])
		next = trimmed
	}
	s.snap.Events = next
	s.snap.UpdatedAt = s.now().Unix()
	if err := s.saveSnapshotLocked(); err != nil {
		s.snap.Events, s.snap.UpdatedAt = prevEvents, prevAt
		return 0, err
	}
	for _, k := range evicted {
		delete(s.seenEvents, k)
	}
	for _, k := range freshKeys {
		s.seenEvents[k] = struct{}{}
	}
	return len(fresh), nil
}

// --- Read queries (defensive copies, non-nil empty slices) ---

func cloneEvent(ev IndexedEvent) IndexedEvent {
	attrs := make(map[string]string, len(ev.Attrs))
	for k, v := range ev.Attrs {
		attrs[k] = v
	}
	ev.Attrs = attrs
	return ev
}

func cloneSolvency(in *SolvencySnapshot) *SolvencySnapshot {
	if in == nil {
		return nil
	}
	cp := *in
	cp.Branches = make([]BranchSolvency, len(in.Branches))
	copy(cp.Branches, in.Branches)
	cp.PoRHealth = make([]PoRHealthView, len(in.PoRHealth))
	copy(cp.PoRHealth, in.PoRHealth)
	if len(in.LowTCRBranches) > 0 {
		cp.LowTCRBranches = append([]string(nil), in.LowTCRBranches...)
	}
	if len(in.UnhealthyBridges) > 0 {
		cp.UnhealthyBridges = append([]string(nil), in.UnhealthyBridges...)
	}
	if len(in.InvariantBreachRealms) > 0 {
		cp.InvariantBreachRealms = append([]string(nil), in.InvariantBreachRealms...)
	}
	return &cp
}

func clampLimit(limit, def, max int) int {
	if limit <= 0 {
		return def
	}
	if limit > max {
		return max
	}
	return limit
}

// Snapshot returns a full defensive copy of the current state.
func (s *FileStore) Snapshot() StateSnapshot {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := StateSnapshot{
		LastHeight:     s.snap.LastHeight,
		UpdatedAt:      s.snap.UpdatedAt,
		Branches:       append([]BranchOverview{}, s.snap.Branches...),
		Vaults:         append([]VaultView{}, s.snap.Vaults...),
		RateCurve:      make(map[string][]RedemptionQueueBand, len(s.snap.RateCurve)),
		StabilityPools: append([]SPPoolView{}, s.snap.StabilityPools...),
		PSM: PSMState{
			Paused:          s.snap.PSM.Paused,
			TotalMintedAusd: s.snap.PSM.TotalMintedAusd,
			AccruedFeesAusd: s.snap.PSM.AccruedFeesAusd,
			Assets:          append([]PSMAssetView{}, s.snap.PSM.Assets...),
		},
		PoRHealth: append([]PoRHealthView{}, s.snap.PoRHealth...),
		Solvency:  cloneSolvency(s.snap.Solvency),
		Events:    make([]IndexedEvent, len(s.snap.Events)),
	}
	for k, bands := range s.snap.RateCurve {
		out.RateCurve[k] = append([]RedemptionQueueBand{}, bands...)
	}
	for i, ev := range s.snap.Events {
		out.Events[i] = cloneEvent(ev)
	}
	return out
}

// Branches returns a copy of all branch overviews.
func (s *FileStore) Branches() []BranchOverview {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]BranchOverview, len(s.snap.Branches))
	copy(out, s.snap.Branches)
	return out
}

// Vaults returns vaults filtered optionally by branchID and owner.
func (s *FileStore) Vaults(branchID, owner string, limit int) []VaultView {
	s.mu.RLock()
	defer s.mu.RUnlock()
	limit = clampLimit(limit, 200, 1000)
	out := make([]VaultView, 0)
	for _, v := range s.snap.Vaults {
		if branchID != "" && v.BranchID != branchID {
			continue
		}
		if owner != "" && v.Owner != owner {
			continue
		}
		out = append(out, v)
		if len(out) >= limit {
			break
		}
	}
	return out
}

// RateCurve returns all rate curves, or only branchID when non-empty.
func (s *FileStore) RateCurve(branchID string) map[string][]RedemptionQueueBand {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make(map[string][]RedemptionQueueBand)
	if branchID != "" {
		if bands, ok := s.snap.RateCurve[branchID]; ok {
			out[branchID] = append([]RedemptionQueueBand{}, bands...)
		} else {
			out[branchID] = []RedemptionQueueBand{}
		}
		return out
	}
	for k, bands := range s.snap.RateCurve {
		out[k] = append([]RedemptionQueueBand{}, bands...)
	}
	return out
}

// StabilityPools returns stability pools filtered optionally by branchID.
func (s *FileStore) StabilityPools(branchID string) []SPPoolView {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]SPPoolView, 0, len(s.snap.StabilityPools))
	for _, p := range s.snap.StabilityPools {
		if branchID != "" && p.BranchID != branchID {
			continue
		}
		out = append(out, p)
	}
	return out
}

// PSM returns a copy of the PSM state.
func (s *FileStore) PSM() PSMState {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return PSMState{
		Paused:          s.snap.PSM.Paused,
		TotalMintedAusd: s.snap.PSM.TotalMintedAusd,
		AccruedFeesAusd: s.snap.PSM.AccruedFeesAusd,
		Assets:          append([]PSMAssetView{}, s.snap.PSM.Assets...),
	}
}

// PoRHealth returns a copy of all PoR health entries.
func (s *FileStore) PoRHealth() []PoRHealthView {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]PoRHealthView, len(s.snap.PoRHealth))
	copy(out, s.snap.PoRHealth)
	return out
}

// Solvency returns a copy of the latest solvency snapshot, or nil if unset.
func (s *FileStore) Solvency() *SolvencySnapshot {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return cloneSolvency(s.snap.Solvency)
}

// Events returns newest-first events matching optional eventType and pkgPath filters.
func (s *FileStore) Events(eventType, pkgPath string, limit int) []IndexedEvent {
	s.mu.RLock()
	defer s.mu.RUnlock()
	limit = clampLimit(limit, 100, 500)
	out := make([]IndexedEvent, 0)
	for i := len(s.snap.Events) - 1; i >= 0 && len(out) < limit; i-- {
		ev := s.snap.Events[i]
		if eventType != "" && ev.Type != eventType {
			continue
		}
		if pkgPath != "" && ev.PkgPath != pkgPath {
			continue
		}
		out = append(out, cloneEvent(ev))
	}
	return out
}

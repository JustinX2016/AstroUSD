export type Locale = "en" | "zh" | "vi" | "tr";

export const LOCALES: { code: Locale; short: string; label: string; native: string }[] = [
  { code: "en", short: "EN", label: "English", native: "English" },
  { code: "zh", short: "中文", label: "Chinese", native: "简体中文" },
  { code: "vi", short: "VI", label: "Vietnamese", native: "Tiếng Việt" },
  { code: "tr", short: "TR", label: "Turkish", native: "Türkçe" },
];

export interface Dictionary {
  meta: {
    title: string;
  };
  common: {
    balance: string;
    connectAdena: string;
    connectAdenaWallet: string;
    cancel: string;
    copy: string;
    copied: string;
    awaitingDeploy: string;
    insufficientBalance: string;
    none: string;
    off: string;
    on: string;
    liveOnChain: string;
    pendingActivation: string;
    refreshTip: string;
    disconnectTip: string;
    networkMainnetLabel: string;
    networkMainnetSub: string;
    networkOnyxLabel: string;
    networkOnyxSub: string;
    networkLocalLabel: string;
    networkLocalSub: string;
    comingSoonPhase2: string;
    branchNotActiveNote: string;
    languageLabel: string;
    statusAwaitingActivation: string;
    statusOracleOffline: string;
    statusPorPending: string;
    safe: string;
    caution: string;
    highRisk: string;
    minShort: string;
    safeTargetShort: string;
    emergencyFloorShort: string;
    showTechnical: string;
    hideTechnical: string;
    readyNoDebt: string;
    upcomingPhase2: string;
    activeOn: string;
  };
  header: {
    subtitle: string;
    ausdSupply: string;
  };
  nav: {
    overview: string;
    overviewSub: string;
    vaults: string;
    vaultsSub: string;
    earn: string;
    earnSub: string;
    redeem: string;
    redeemSub: string;
    por: string;
    porSub: string;
    docs: string;
    docsSub: string;
    gnotFaucet: string;
    wethFaucet: string;
    usdcFaucet: string;
    faucetsHint: string;
    claimFaucetTitle: string;
    realmLabel: string;
    faucetLabel: string;
    wethFaucetDesc: string;
    usdcFaucetDesc: string;
  };
  footer: {
    brand: string;
    tagline: string;
  };
  overview: {
    hero: {
      badge: string;
      titleStart: string;
      titleHighlight: string;
      leadPrefix: string;
      leadMid: string;
      leadSuffix: string;
      ctaBorrow: string;
      ctaDocs: string;
      kpiSupply: string;
      kpiGnotBacking: string;
      kpiGnotPrice: string;
      kpiMinColl: string;
      kpiLiveFeed: string;
      kpiOracleFeed: string;
      kpiWethReserve: string;
      kpiMintPaused: string;
      kpiVerified: string;
      kpiPor: string;
      kpiHealth: string;
      kpiPassed: string;
      kpiSafetyChecks: string;
      captionFlow: string;
      captionNetwork: string;
      heroAlt: string;
    };
    problems: {
      eyebrow: string;
      title: string;
      subtitle: string;
      problemBadge: string;
      solutionPrefix: string;
      items: [
        { problem: string; cause: string; solution: string; detail: string },
        { problem: string; cause: string; solution: string; detail: string },
        { problem: string; cause: string; solution: string; detail: string },
        { problem: string; cause: string; solution: string; detail: string },
      ];
    };
    arch: {
      eyebrow: string;
      title: string;
      subtitle: string;
      cta: string;
      imgAlt: string;
      layers: [
        { step: string; tag: string; title: string; desc: string },
        { step: string; tag: string; title: string; desc: string },
        { step: string; tag: string; title: string; desc: string },
        { step: string; tag: string; title: string; desc: string },
      ];
    };
    porShield: {
      badge: string;
      title: string;
      bodyPrefix: string;
      bodyMid1: string;
      bodyMid2: string;
      bodySuffix: string;
      bullet1Title: string;
      bullet1Body: string;
      bullet2Title: string;
      bullet2Body: string;
      ctaMonitor: string;
      ctaPsm: string;
      imgAlt: string;
    };
    pegYield: {
      badge: string;
      title: string;
      bodyPrefix: string;
      bodyHighlight: string;
      bodySuffix: string;
      splitSp: string;
      splitSpSub: string;
      splitReserve: string;
      splitReserveSub: string;
      splitOracle: string;
      splitOracleSub: string;
      ctaPool: string;
      ctaVault: string;
      imgAlt: string;
    };
    scorecard: {
      eyebrow: string;
      title: string;
      items: [
        { value: string; label: string; sub: string },
        { value: string; label: string; sub: string },
        { value: string; label: string; sub: string },
        { value: string; label: string; sub: string },
        { value: string; label: string; sub: string },
        { value: string; label: string; sub: string },
      ];
    };
    ecosystem: {
      eyebrow: string;
      title: string;
      openAstroPerp: string;
      nodes: [
        { name: string; role: string },
        { name: string; role: string },
        { name: string; role: string },
        { name: string; role: string },
      ];
    };
    cta: {
      title: string;
      bodyPrefix: string;
      bodySuffix: string;
      mainnetBodySuffix: string;
      btnVaults: string;
      btnDocs: string;
    };
  };
  guide: {
    eyebrow: string;
    title: string;
    subtitle: string;
    toggleOpen: string;
    toggleClose: string;
    stepOf: string;
    prev: string;
    next: string;
    proTipLabel: string;
    steps: [
      {
        shortTitle: string;
        title: string;
        summary: string;
        bullets: [string, string, string];
        tip: string;
        ctaLabel: string;
        targetTab: "vaults" | "earn" | "redeem" | "por";
      },
      {
        shortTitle: string;
        title: string;
        summary: string;
        bullets: [string, string, string];
        tip: string;
        ctaLabel: string;
        targetTab: "vaults" | "earn" | "redeem" | "por";
      },
      {
        shortTitle: string;
        title: string;
        summary: string;
        bullets: [string, string, string];
        tip: string;
        ctaLabel: string;
        targetTab: "vaults" | "earn" | "redeem" | "por";
      },
      {
        shortTitle: string;
        title: string;
        summary: string;
        bullets: [string, string, string];
        tip: string;
        ctaLabel: string;
        targetTab: "vaults" | "earn" | "redeem" | "por";
      },
    ];
  };
  riskBar: {
    title: string;
    ratePrefix: string;
    aheadSuffix: string;
    lowRisk: string;
    moderateRisk: string;
    firstInLine: string;
    you: string;
    leftHint: string;
    rightHint: string;
    suggestSafe: string;
    aprSuffix: string;
    debtAhead: string;
  };
  vaults: {
    introBadge: string;
    introTitle: string;
    introSub: string;
    introSteps: [string, string, string];
    safetyPresetsLabel: string;
    presetSafe: string;
    presetBalanced: string;
    presetHigher: string;
    tipCollateralRatio: string;
    tipLiqPrice: string;
    tipGasReserve: string;
    tipAutoRate: string;
    priceDropBuffer: string;
    wethBridged: string;
    gnotNative: string;
    wethSub: string;
    gnotSub: string;
    porPending: string;
    blocked: string;
    isolated: string;
    price: string;
    debt: string;
    capPrefix: string;
    tcr: string;
    avgRate: string;
    vaultsCount: string;
    openVaultTitle: string;
    borrowTitle: string;
    nativeSub: string;
    bridgedSub: string;
    porBlockedNote: string;
    collateral: string;
    borrow: string;
    maxPrefix: string;
    autoRateLabel: string;
    autoRateSub: string;
    minRate: string;
    maxRate: string;
    delegateHintBefore: string;
    delegateHintBold: string;
    delegateHintAfter: string;
    collateralValue: string;
    totalDebt: string;
    annualInterest: string;
    collateralRatio: string;
    liqPrice: string;
    gasReserveRefund: string;
    connectToOpen: string;
    mintingBlocked: string;
    openVaultBtn: string;
    enterCollateral: string;
    insufficientSym: string;
    waitingOracle: string;
    minDebtErr: string;
    icrBelowMcr: string;
    atomicUgnotHint: string;
    atomicGrc20Hint: string;
    myVaults: string;
    myVaultsSubConnected: string;
    myVaultsSubDisconnected: string;
    connectPrompt: string;
    noOpenVaults: string;
    awaitingOnyx: string;
    enableDelegate: string;
    disableDelegate: string;
    vaultLabel: string;
    boundsLabel: string;
    closeVaultTitle: string;
    repayNet: string;
    gasReserveRefundSummary: string;
    receive: string;
    vaultNum: string;
    aprLabel: string;
    autoRateStatus: string;
    redemptionAhead: string;
    adjustBtn: string;
    closeBtn: string;
    adjustTitle: string;
    addCollSummary: string;
    withdrawSummary: string;
    mintSummary: string;
    repaySummary: string;
    newRate: string;
    cooldownFee: string;
    newIcr: string;
    addBtn: string;
    withdrawBtn: string;
    repayBtn: string;
    mintBtn: string;
    ugnotSendHint: string;
    autoApproveHint: string;
    interestRate: string;
    cooldownWarn: string;
    resultingIcr: string;
    reviewAdjustment: string;
    summaryCollateral: string;
    summaryBorrow: string;
    summaryRate: string;
    summaryIcr: string;
    summaryLiqPrice: string;
    summaryAutoRate: string;
    wethFaucetTitle: string;
    wethFaucetAmount: string;
  };
  earn: {
    introBadge: string;
    introTitle: string;
    introSub: string;
    introSteps: [string, string, string];
    estReturnsTitle: string;
    estMonthly: string;
    estYearly: string;
    cooldownRuleLabel: string;
    cooldownRuleVal: string;
    revenueSplitLabel: string;
    revenueSplitVal: string;
    zeroInflationLabel: string;
    zeroInflationVal: string;
    technicalStateToggle: string;
    poolTitle: string;
    poolSub: string;
    totalApr: string;
    borrowInterestShare: string;
    liqBonus: string;
    discountSuffix: string;
    deposits: string;
    coversDebt: string;
    earnTitle: string;
    earnSub: string;
    depositTab: string;
    withdrawTab: string;
    depositLabel: string;
    withdrawLabel: string;
    borrowAprRow: string;
    liqBonusAprRow: string;
    totalAprRow: string;
    branchDebtRow: string;
    avgRateRow: string;
    minDepositRow: string;
    splitNote: string;
    connectToDeposit: string;
    connectToWithdraw: string;
    depositBtn: string;
    withdrawBtn: string;
    depositTxTitle: string;
    withdrawTxTitle: string;
    amountLabel: string;
    estAprLabel: string;
    estYearlyLabel: string;
    collGainSummary: string;
    yieldSummary: string;
    yourPosition: string;
    posSubConnected: string;
    posSubDisconnected: string;
    compoundedDeposit: string;
    collGain: string;
    ausdYield: string;
    claimable: string;
    usedInLiq: string;
    usedInLiqSub: string;
    claimBtn: string;
    compoundBtn: string;
    claimTxTitle: string;
    compoundTxTitle: string;
    foldedIntoPrincipal: string;
    accumulatorLabel: string;
    mechanicsTitle: string;
    mechanicsSub: string;
    branchIsolation: string;
    onlySuffix: string;
    spLiqBonus: string;
    keeperTipGas: string;
    precisionGuard: string;
    emptyDustSweep: string;
  };
  redeem: {
    introBadge: string;
    introTitle: string;
    introSub: string;
    introSteps: [string, string, string];
    venueRedeem: string;
    venuePsm: string;
    tipBaseRate: string;
    tipMaxFee: string;
    tipQueueHead: string;
    dynamicDepegFeeNote: string;
    gateActive: string;
    gateReserve: string;
    gatePrice: string;
    gateCap: string;
    gateHardCap: string;
    comparisonTitle: string;
    comparisonSub: string;
    colRoute: string;
    colEntrypoint: string;
    colFee: string;
    colReceive: string;
    colUsdValue: string;
    bestBadge: string;
    redeemRoute: string;
    noActiveBranchDebt: string;
    redeemNote: string;
    psmRoute: string;
    exceedsCustody: string;
    psmAlwaysOpen: string;
    dexRoute: string;
    dexVenue: string;
    dexNote: string;
    redeemTitle: string;
    redeemSub: string;
    redeemLabel: string;
    decayedBaseRate: string;
    redemptionFee: string;
    feeLabel: string;
    youReceivePrice: string;
    maxFeeGuard: string;
    queueHead: string;
    noQueueVaults: string;
    bandVaults: string;
    connectToRedeem: string;
    insufficientAusd: string;
    feeAboveMax: string;
    noActiveDebt: string;
    redeemBtn: string;
    redeemTxTitle: string;
    burnLabel: string;
    psmTitle: string;
    psmSub: string;
    swapIn: string;
    swapOut: string;
    psmUsage: string;
    ofSupply: string;
    mintRoomLeft: string;
    hardCapLabel: string;
    youReceive: string;
    swapBlockedNote: string;
    connectToSwap: string;
    swapInBtn: string;
    swapInBlockedBtn: string;
    swapOutBtn: string;
    psmInTitle: string;
    psmOutTitle: string;
    inLabel: string;
    outMinLabel: string;
    gatesLabel: string;
    gatesGreen: string;
    usdcFaucetTitle: string;
    usdcFaucetAmount: string;
  };
  por: {
    introBadge: string;
    introTitle: string;
    introSub: string;
    introSteps: [string, string, string];
    safetyHeader: string;
    allChecksPassed: string;
    waitingActivation: string;
    explorerNames: [string, string, string, string, string, string, string, string];
    awaitingDeploy: string;
    nilAllOk: string;
    violation: string;
    realmsPassing: string;
    liveTarget: string;
    ausdSupply: string;
    chainPrefix: string;
    cdpDebt: string;
    overcollateralized: string;
    noDebtMinted: string;
    psmBacked: string;
    capSupply: string;
    cap25Supply: string;
    porTitle: string;
    porSub: string;
    liveOnChain: string;
    step0Pending: string;
    porEmptyActive: string;
    porEmptyAwaiting: string;
    colReserve: string;
    colAsset: string;
    colReservesLiabilities: string;
    colBacking: string;
    colRound: string;
    colUpdated: string;
    colMintGuard: string;
    openBadge: string;
    blockedBadge: string;
    branchTcr: string;
    priceMissing: string;
    invariantsTitle: string;
    invariantsSub: string;
    invariantsEmpty: string;
    explorerTitle: string;
    explorerSub: string;
    matrixTitle: string;
    matrixSub: string;
    liveUsdcOracle: string;
    rules: [
      { trigger: string; guard: string; effect: string },
      { trigger: string; guard: string; effect: string },
      { trigger: string; guard: string; effect: string },
      { trigger: string; guard: string; effect: string },
    ];
    ecosystemEyebrow: string;
    ecosystemTitle: string;
    ecosystemBody: string;
    yourBalance: string;
    useAstroPerp: string;
  };
  docs: {
    bannerBadge: string;
    title: string;
    subtitle: string;
    contents: string;
    sourceSpecs: string;
    sections: [
      { id: "guide"; label: string; eyebrow: string; title: string },
      { id: "overview"; label: string; eyebrow: string; title: string },
      { id: "architecture"; label: string; eyebrow: string; title: string },
      { id: "mechanics"; label: string; eyebrow: string; title: string },
      { id: "security"; label: string; eyebrow: string; title: string },
      { id: "risk"; label: string; eyebrow: string; title: string },
      { id: "quickstart"; label: string; eyebrow: string; title: string },
    ];
    s1Body: string;
    s1Cards: [
      { title: string; desc: string },
      { title: string; desc: string },
      { title: string; desc: string },
      { title: string; desc: string },
    ];
    s2ImgAlt: string;
    s2Body: string;
    s2TableLevel: string;
    s2TablePkg: string;
    s2TableResp: string;
    dagRoles: string[];
    s3RoundingTitle: string;
    s3RoundingBody: string;
    s3QueueTitle: string;
    s3QueueBody: string;
    s3SpTitle: string;
    s3SpBody: string;
    s3PsmTitle: string;
    s3PsmBody: string;
    s4ImgAlt: string;
    s4NoteTitle: string;
    s4NoteBody: string;
    s4InvariantsTitle: string;
    s4Invariants: string[];
    s4AuditTitle: string;
    auditFixes: [
      { ref: string; severity: string; title: string; detail: string },
      { ref: string; severity: string; title: string; detail: string },
      { ref: string; severity: string; title: string; detail: string },
      { ref: string; severity: string; title: string; detail: string },
    ];
    s5ImgAlt: string;
    s5TableParam: string;
    s5TableUgnot: string;
    s5TableWeth: string;
    s5TablePsm: string;
    s5Params: string[];
    s6TableRealm: string;
    s6TableOnyx: string;
    s6TableMainnet: string;
    s6SdkTitle: string;
    s6CliTitle: string;
  };
  txModal: {
    onePopup: string;
    messageSingular: string;
    messagePlural: string;
    atomic: string;
    buildingManifest: string;
    fetchingBundle: string;
    adenaManifest: string;
    signer: string;
    memo: string;
    showCli: string;
    hideCli: string;
    signWithAdena: string;
    connectError: string;
    pullError: string;
    stepsTitle: string;
    networkFeeLabel: string;
    showTechnical: string;
    hideTechnical: string;
    stepFallback: string;
    stepLabels: {
      Approve: string;
      OpenVaultUgnot: string;
      OpenVaultGRC20: string;
      AdjustVault: string;
      CloseVault: string;
      SetRateDelegate: string;
      Deposit: string;
      Withdraw: string;
      ClaimGains: string;
      CompoundYield: string;
      Redeem: string;
      SwapInToAUSD: string;
      SwapOutFromAUSD: string;
      Faucet: string;
    };
  };
  toasts: {
    rpcFailed: string;
    adenaConnected: string;
    adenaNotInstalled: string;
    connectionRejected: string;
    noActiveAccount: string;
    adenaNotDetected: string;
    connectFirst: string;
    broadcastOk: string;
  };
}

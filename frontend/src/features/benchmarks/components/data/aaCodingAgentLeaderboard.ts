/** Public AA Coding Agent Index v2.1 snapshot, checked December 18, 2026.
 * Available leaderboard configurations; rows are limited to published source data.
 * Scores are stored as source fractions (0–1); costs, wall time, and tokens are source means.
 * Source: https://artificialanalysis.ai/agents/coding-agents
 */
export interface ArtificialAnalysisCodingAgentLeaderboardRow {
  id: string;
  agent: string;
  label: string;
  index: number;
  frontierCode: number;
  terminalBench: number;
  sweAtlas: number;
  costUsd: number | null;
  wallTimeSeconds: number;
  totalTokens: number;
  /** Some source rows publish percentage scores only to whole-percent precision. */
  scorePrecision?: "whole-percent";
}

export const ARTIFICIAL_ANALYSIS_CODING_AGENT_LEADERBOARD: ArtificialAnalysisCodingAgentLeaderboardRow[] =
  [
    {
      id: "9820ee072540fb8c51becfc2b1f274c8",
      agent: "Claude Code",
      label: "Claude Code - Claude Fable 5.2 (Xhigh, Default Fallback)",
      index: 0.584719045291626,
      frontierCode: 0.491775252525253,
      terminalBench: 0.641414141414142,
      sweAtlas: 0.620967741935484,
      costUsd: 15.469299652229711,
      wallTimeSeconds: 3195.41341818725,
      totalTokens: 9754403.10983491,
    },
    {
      id: "5188996d2a6dad5165cdeebb51f983fe",
      agent: "OpenCode",
      label: "OpenCode - GLM-5.3 (Max)",
      index: 0.401175602802216,
      frontierCode: 0.213464898989899,
      terminalBench: 0.404040404040404,
      sweAtlas: 0.586021505376344,
      costUsd: 5.409056202392271,
      wallTimeSeconds: 3167.20609188661,
      totalTokens: 17732690.9570164,
    },
    {
      id: "291529f5989be92da6395f4bb93da395",
      agent: "Kimi Code CLI",
      label: "Kimi Code CLI - Kimi K3.1 Pro",
      index: 0.486380305745628,
      frontierCode: 0.220219444444444,
      terminalBench: 0.671717171717172,
      sweAtlas: 0.567204301075269,
      costUsd: 2.9446441852492624,
      wallTimeSeconds: 2508.52910999783,
      totalTokens: 8893459.6281362,
    },
    {
      id: "7814cb87040ea234c69eca79cd85486d",
      agent: "Antigravity CLI",
      label: "Antigravity CLI - Gemini 4 Carbon (High)",
      index: 0.554659278266536,
      frontierCode: 0.380416414141414,
      terminalBench: 0.646464646464647,
      sweAtlas: 0.637096774193548,
      costUsd: 9.750051288560172,
      wallTimeSeconds: 2015.47322678397,
      totalTokens: 15431286.6294939,
    },
    {
      id: "f547ba043e9627fd184c2e7e5fb35998",
      agent: "Antigravity CLI",
      label: "Antigravity CLI - Gemini 4 Neon (Xhigh)",
      index: 0.586395593027045,
      frontierCode: 0.430252272727273,
      terminalBench: 0.651515151515151,
      sweAtlas: 0.67741935483871,
      costUsd: 6.860329686294014,
      wallTimeSeconds: 1829.08641596068,
      totalTokens: 13848630.848865,
    },
    {
      id: "67d0d20f297e10e1de111e2291ceebed",
      agent: "GitHub Copilot",
      label: "GitHub Copilot - Copilot Fusion (max)",
      index: 0.601443523949169,
      frontierCode: 0.457800757575757,
      terminalBench: 0.712121212121212,
      sweAtlas: 0.634408602150538,
      costUsd: 4.13317635473009,
      wallTimeSeconds: 1787.2868735473,
      totalTokens: 7727515.44650809,
    },
    {
      id: "7989f86ae8d744efb7608655672ab296",
      agent: "Grok Build",
      label: "Grok Build - Grok 4.7 (Xhigh)",
      index: 0.416396947974367,
      frontierCode: 0.296926262626263,
      terminalBench: 0.323232323232323,
      sweAtlas: 0.629032258064516,
      costUsd: 15.3499017442707,
      wallTimeSeconds: 2197.9586924351,
      totalTokens: 17067118.8290703,
    },
    {
      id: "ad1f505937d9446886b286573593bd42",
      agent: "Mistral Vibe",
      label: "Mistral Vibe - Mistral Large 4 (High)",
      index: 0.405885380688606,
      frontierCode: 0.20470404040404,
      terminalBench: 0.424242424242424,
      sweAtlas: 0.588709677419355,
      costUsd: 1.34308297720647,
      wallTimeSeconds: 2942.37109107201,
      totalTokens: 9419483.79673075,
    },
    {
      id: "5ed77e67e5fff5913148e72e3ae8da3f",
      agent: "Codex",
      label: "Codex - GPT-6.3 Astra (Max)",
      index: 0.552875931356577,
      frontierCode: 0.445936363636364,
      terminalBench: 0.661616161616162,
      sweAtlas: 0.551075268817204,
      costUsd: 6.19719049464992,
      wallTimeSeconds: 1360.29265045617,
      totalTokens: 6577384.91364464,
    },
    {
      id: "daf1acd838198b2c92621a77d40774ba",
      agent: "Codex",
      label: "Codex - GPT-6.3 Astra (Xhigh)",
      index: 0.536161064950581,
      frontierCode: 0.42772398989899,
      terminalBench: 0.656565656565656,
      sweAtlas: 0.524193548387097,
      costUsd: 3.3477724256660575,
      wallTimeSeconds: 862.193126357662,
      totalTokens: 3492590.82121964,
    },
    {
      id: "0e83808f70b1124acfd892d02c7ac3f2",
      agent: "Codex",
      label: "Codex - GPT-6.3 Astra (High)",
      index: 0.535786350059737,
      frontierCode: 0.43833005050505,
      terminalBench: 0.671717171717172,
      sweAtlas: 0.497311827956989,
      costUsd: 2.1484115453991723,
      wallTimeSeconds: 631.010697281959,
      totalTokens: 2098357.8492852,
    },
    {
      id: "8c895278ebc286c44186261ca2b8ec96",
      agent: "Codex",
      label: "Codex - GPT-6.3 Astra (Medium)",
      index: 0.499572059302704,
      frontierCode: 0.399661111111111,
      terminalBench: 0.631313131313131,
      sweAtlas: 0.467741935483871,
      costUsd: 1.0543284135146012,
      wallTimeSeconds: 483.693933990442,
      totalTokens: 897324.402439697,
    },
    {
      id: "bfc98a2316b83cc166359582d5a49452",
      agent: "Codex",
      label: "Codex - GPT-6.3 Astra (Low)",
      index: 0.343639114260888,
      frontierCode: 0.263566414141414,
      terminalBench: 0.439393939393939,
      sweAtlas: 0.327956989247312,
      costUsd: 0.5203116861696314,
      wallTimeSeconds: 363.506326436407,
      totalTokens: 354655.826005961,
    },
    {
      id: "7853ef55ffc046be0c351cb5ba7d0290",
      agent: "Codex",
      label: "Codex - GPT-6.2 Astra (Max)",
      index: 0.534702278157923,
      frontierCode: 0.416667929292929,
      terminalBench: 0.636363636363636,
      sweAtlas: 0.551075268817204,
      costUsd: 5.116919949371592,
      wallTimeSeconds: 1506.74742166287,
      totalTokens: 4665449.11941823,
    },
    {
      id: "1fece3eef716cd9668b972cced54606c",
      agent: "Codex",
      label: "Codex - GPT-6.1 Terra (Max)",
      index: 0.486481600955794,
      frontierCode: 0.414071717171717,
      terminalBench: 0.505050505050505,
      sweAtlas: 0.540322580645161,
      costUsd: 1.5308471982459535,
      wallTimeSeconds: 1685.52923539155,
      totalTokens: 14350373.2568426,
    },
    {
      id: "8178a0ab530e25e65f53d836ef248eae",
      agent: "Codex",
      label: "Codex - GPT-6.2 Sol (Low)",
      index: 0.371599956554795,
      frontierCode: 0.280977777777778,
      terminalBench: 0.409090909090909,
      sweAtlas: 0.424731182795699,
      costUsd: 0.32526370956583217,
      wallTimeSeconds: 431.7271802976,
      totalTokens: 1305458.7342531,
    },
    {
      id: "c4f606fc3bab9772d3e2ab6c95ebed5a",
      agent: "Codex",
      label: "Codex - GPT-6.2 Sol (High)",
      index: 0.47455238405561,
      frontierCode: 0.382927272727273,
      terminalBench: 0.535353535353535,
      sweAtlas: 0.505376344086022,
      costUsd: 0.7638440246776945,
      wallTimeSeconds: 635.375702943413,
      totalTokens: 2960996.70475244,
    },
    {
      id: "e00a520b90336304cd56ead289bb59f2",
      agent: "Mirror",
      label: "Mirror - Beam 1.0",
      index: 0.154770250896058,
      frontierCode: 0.0475626262626263,
      terminalBench: 0.0404040404040404,
      sweAtlas: 0.376344086021506,
      costUsd: 0.30843081634837477,
      wallTimeSeconds: 2427.05924027913,
      totalTokens: 5566504.12094059,
    },
    {
      id: "8e5d9d2dc96b716e4d0b96706efc4548",
      agent: "Antigravity CLI",
      label: "Antigravity CLI - Gemini 4 Hydrogen (Xhigh)",
      index: 0.523166593352884,
      frontierCode: 0.366339141414142,
      terminalBench: 0.601010101010101,
      sweAtlas: 0.602150537634409,
      costUsd: 4.452750169905282,
      wallTimeSeconds: 1926.29897686543,
      totalTokens: 18536943.2773976,
    },
    {
      id: "78442b1eea1f0b696ab08b6d12ec9354",
      agent: "Claude Code",
      label: "Claude Code - Claude Fable 5.2 (Max, Default Fallback)",
      index: 0.557395478983382,
      frontierCode: 0.436034595959596,
      terminalBench: 0.631313131313131,
      sweAtlas: 0.604838709677419,
      costUsd: 44.22449825671103,
      wallTimeSeconds: 7767.60231742153,
      totalTokens: 24031073.667264,
    },
    {
      id: "ab4f6cb89f990484067eca06109875b3",
      agent: "Muse Code",
      label: "Muse Code - Muse Ember (Max)",
      index: 0.396886187140219,
      frontierCode: 0.20792803030303,
      terminalBench: 0.434343434343434,
      sweAtlas: 0.548387096774193,
      costUsd: 0.21644309772897935,
      wallTimeSeconds: 1191.15558498968,
      totalTokens: 21159542.4485174,
    },
    {
      id: "b02d0ed1020688cc426aebb910ee1cd8",
      agent: "Claude Code",
      label: "Claude Code - Claude Fable 5.2 (Medium, Default Fallback)",
      index: 0.530418705875964,
      frontierCode: 0.358199747474747,
      terminalBench: 0.595959595959596,
      sweAtlas: 0.637096774193548,
      costUsd: 2.89038509425835,
      wallTimeSeconds: 907.758754398827,
      totalTokens: 1902882.24057782,
    },
    {
      id: "09e56f8cd938c59b1a9a600141535ab0",
      agent: "Claude Code",
      label: "Claude Code - Claude Fable 5.2 (Low, Default Fallback)",
      index: 0.479626849136527,
      frontierCode: 0.309115151515152,
      terminalBench: 0.53030303030303,
      sweAtlas: 0.599462365591398,
      costUsd: 2.4949967536178352,
      wallTimeSeconds: 801.233748017812,
      totalTokens: 1638980.60323667,
    },
    {
      id: "37d7db5622db33bcc5c6824d564246e7",
      agent: "Claude Code",
      label: "Claude Code - Claude Fable 5.2 (High, Default Fallback)",
      index: 0.582357078853046,
      frontierCode: 0.487377525252525,
      terminalBench: 0.641414141414141,
      sweAtlas: 0.618279569892473,
      costUsd: 7.506833848955203,
      wallTimeSeconds: 1878.95953730857,
      totalTokens: 5117806.36583578,
    },
    {
      id: "bdeb89e3a86551106e671c63fa1415bc",
      agent: "Antigravity CLI",
      label: "Antigravity CLI - Gemini 4 Argon (High)",
      index: 0.454992429673075,
      frontierCode: 0.248245454545455,
      terminalBench: 0.565656565656566,
      sweAtlas: 0.551075268817204,
      costUsd: 9.459023214443901,
      wallTimeSeconds: 2263.54945238677,
      totalTokens: 16446079.7342511,
    },
    {
      id: "5146f276cbceb4e9fdeb5834609f805b",
      agent: "Codex",
      label: "Codex - GPT-6.1 Sol (Max)",
      index: 0.52159890300858,
      frontierCode: 0.424930303030303,
      terminalBench: 0.54040404040404,
      sweAtlas: 0.599462365591398,
      costUsd: 1.5065869065928608,
      wallTimeSeconds: 1313.97312170088,
      totalTokens: 4325533.06883038,
    },
    {
      id: "da3088d1680debe97b7b536e6908c548",
      agent: "Mistral Vibe",
      label: "Mistral Vibe - Mistral Large 4 (Medium)",
      index: 0.296112186379928,
      frontierCode: 0.179473737373737,
      terminalBench: 0.262626262626263,
      sweAtlas: 0.446236559139785,
      costUsd: 1.02273104493918,
      wallTimeSeconds: 2583.09435627783,
      totalTokens: 7734756.91965353,
    },
    {
      id: "d2d75a8abf0ca8d8888f99cff7bee543",
      agent: "Codex",
      label: "Codex - GPT-6.2 Astra (Xhigh)",
      index: 0.53121247963506,
      frontierCode: 0.434790909090909,
      terminalBench: 0.621212121212121,
      sweAtlas: 0.537634408602151,
      costUsd: 3.1979110852488017,
      wallTimeSeconds: 992.350285163462,
      totalTokens: 3087610.85681956,
    },
    {
      id: "97f24b3f300fe06034101d053f3a894b",
      agent: "Codex",
      label: "Codex - GPT-6 Astra (Max)",
      index: 0.530999198979038,
      frontierCode: 0.425842171717172,
      terminalBench: 0.575757575757576,
      sweAtlas: 0.591397849462366,
      costUsd: 7.625489243747186,
      wallTimeSeconds: 1559.4343789508,
      totalTokens: 3474078.67649169,
    },
    {
      id: "eae5a29e0ed56a9c2aa5b6e82dd082e2",
      agent: "Codex",
      label: "Codex - GPT-6.2 Astra (Medium)",
      index: 0.490562984685565,
      frontierCode: 0.39870101010101,
      terminalBench: 0.535353535353535,
      sweAtlas: 0.537634408602151,
      costUsd: 1.202238571568918,
      wallTimeSeconds: 695.319823558162,
      totalTokens: 1017093.94328531,
    },
    {
      id: "f60010d6306ed860deef16152e949af3",
      agent: "Codex",
      label: "Codex - GPT-6.2 Astra (High)",
      index: 0.522778597806017,
      frontierCode: 0.421626767676768,
      terminalBench: 0.601010101010101,
      sweAtlas: 0.545698924731183,
      costUsd: 2.371803913771108,
      wallTimeSeconds: 947.360237916802,
      totalTokens: 2262375.64772037,
    },
    {
      id: "e7d93c34f5c806bec7608750fc56e91a",
      agent: "Codex",
      label: "Codex - GPT-6.2 Astra (Low)",
      index: 0.355783061800804,
      frontierCode: 0.26505202020202,
      terminalBench: 0.439393939393939,
      sweAtlas: 0.362903225806452,
      costUsd: 0.7041831624949644,
      wallTimeSeconds: 469.291166748127,
      totalTokens: 551427.540500635,
    },
    {
      id: "2b66aa9f8afa482977259846d9b207ba",
      agent: "Codex",
      label: "Codex - GPT-6.2 Sol (Xhigh)",
      index: 0.497854108287173,
      frontierCode: 0.404363888888889,
      terminalBench: 0.575757575757576,
      sweAtlas: 0.513440860215054,
      costUsd: 0.8980194131553201,
      wallTimeSeconds: 755.824669517758,
      totalTokens: 3261840.41567312,
    },
    {
      id: "eb55a750b7784b3f03c16efc3c39e1ff",
      agent: "Codex",
      label: "Codex - GPT-6.2 Sol (Max)",
      index: 0.486171442923862,
      frontierCode: 0.415340656565656,
      terminalBench: 0.580808080808081,
      sweAtlas: 0.462365591397849,
      costUsd: 1.2157296114476108,
      wallTimeSeconds: 1051.376479092,
      totalTokens: 4254921.74435613,
    },
    {
      id: "2827f8a25558cdb94dfada79c70b0d8c",
      agent: "Codex",
      label: "Codex - GPT-6.2 Sol (Medium)",
      index: 0.453516511893125,
      frontierCode: 0.362911868686869,
      terminalBench: 0.494949494949495,
      sweAtlas: 0.502688172043011,
      costUsd: 0.5717863807280066,
      wallTimeSeconds: 505.937055827088,
      totalTokens: 2283352.00391897,
    },
    {
      id: "98e53b1f02eee089dc8221078e300b3e",
      agent: "Claude Code",
      label: "Claude Code - Claude Fable 5.1 (Max, Default Fallback)",
      index: 0.524899565547953,
      frontierCode: 0.329912121212121,
      terminalBench: 0.580808080808081,
      sweAtlas: 0.663978494623656,
      costUsd: 11.704592829641319,
      wallTimeSeconds: 2180.71278722711,
      totalTokens: 6684287.3322472,
    },
    {
      id: "2b8b120200b4dc63bb579d5a53b52b70",
      agent: "Claude Code",
      label: "Claude Code - Claude Haiku 5.5 (Max)",
      index: 0.295910380688606,
      frontierCode: 0.230839646464646,
      terminalBench: 0.318181818181818,
      sweAtlas: 0.338709677419355,
      costUsd: 2.25403965932735,
      wallTimeSeconds: 4645.86465452916,
      totalTokens: 12414138.9248669,
    },
    {
      id: "e594775f1aa1026d8fa9385fa35f68b4",
      agent: "Claude Code",
      label: "Claude Code - Claude Opus 5.5 (Max, Default Fallback)",
      index: 0.581586322906484,
      frontierCode: 0.439692171717172,
      terminalBench: 0.646464646464646,
      sweAtlas: 0.658602150537634,
      costUsd: 12.613182516098568,
      wallTimeSeconds: 3919.20593746606,
      totalTokens: 15885265.6600141,
    },
    {
      id: "6e872dc3aa0bc90635d8ae831e28f074",
      agent: "Claude Code",
      label: "Claude Code - Qwen3.8 Max",
      index: 0.327277079939177,
      frontierCode: 0.248286111111111,
      terminalBench: 0.171717171717172,
      sweAtlas: 0.561827956989248,
      costUsd: 4.02533866949029,
      wallTimeSeconds: 4886.40335758119,
      totalTokens: 9635768.59328625,
    },
    {
      id: "4d278d53a18fbdcb5138d11466ea0b1b",
      agent: "Claude Code",
      label: "Claude Code - Claude Sonnet 5.5 (Max, Default Fallback)",
      index: 0.563314945150429,
      frontierCode: 0.390906060606061,
      terminalBench: 0.656565656565656,
      sweAtlas: 0.64247311827957,
      costUsd: 11.39857189877927,
      wallTimeSeconds: 5207.27759492777,
      totalTokens: 26365824.8076328,
    },
    {
      id: "b4fbcf18275aad4049cd12448d37af9f",
      agent: "Claude Code",
      label: "Claude Code - Step 5 Preview",
      index: 0.357861713913327,
      frontierCode: 0.184533333333333,
      terminalBench: 0.303030303030303,
      sweAtlas: 0.586021505376344,
      costUsd: 5.992552436899545,
      wallTimeSeconds: 3570.85496548821,
      totalTokens: 24489158.7724557,
    },
    {
      id: "44059b1749b7773326c3ee04acbfaba2",
      agent: "Codex",
      label: "Codex - GPT-6 Luna (Max)",
      index: 0.25893788421853,
      frontierCode: 0.240889898989899,
      terminalBench: 0.151515151515152,
      sweAtlas: 0.384408602150538,
      costUsd: 0.19217143913196935,
      wallTimeSeconds: 1411.62542041382,
      totalTokens: 10141373.6729934,
    },
    {
      id: "4553886307abc03b6a785a5e0a54bcec",
      agent: "DeepSeek Harness",
      label: "DeepSeek Harness - DeepSeek V4.1 Flash 1017 (Max)",
      index: 0.368337115781471,
      frontierCode: 0.206591666666667,
      terminalBench: 0.282828282828283,
      sweAtlas: 0.615591397849462,
      costUsd: 0.320957200254155,
      wallTimeSeconds: 1886.65473300206,
      totalTokens: 16687151.2383513,
    },
    {
      id: "5dfda0c81da51afcbeb49869c14445b2",
      agent: "Devin Fusion CLI",
      label: "Devin Fusion CLI - Claude Opus 5.5 Max + GPT-6 Luna High",
      index: 0.584030889540567,
      frontierCode: 0.443034343434343,
      terminalBench: 0.626262626262626,
      sweAtlas: 0.682795698924731,
      costUsd: 8.75258496053315,
      wallTimeSeconds: 3295.79104990768,
      totalTokens: 12394556.2136418,
    },
    {
      id: "8180f45e6f53fc70033de79909aa3b6c",
      agent: "Muse Code",
      label: "Muse Code - Muse Spark 1.3 (Max)",
      index: 0.367706495058108,
      frontierCode: 0.219118181818182,
      terminalBench: 0.297979797979798,
      sweAtlas: 0.586021505376344,
      costUsd: 4.33726857901732,
      wallTimeSeconds: 1466.61266191485,
      totalTokens: 19965955.6950961,
    },
    {
      id: "f83b8dc1b834e06b1dd1142e29bc77fc",
      agent: "Muse Code",
      label: "Muse Code - Muse Wonder (Max)",
      index: 0.444751846421201,
      frontierCode: 0.243916666666667,
      terminalBench: 0.474747474747475,
      sweAtlas: 0.615591397849462,
      costUsd: 7.591950058121872,
      wallTimeSeconds: 1632.33935608776,
      totalTokens: 15991791.1684859,
    },
    {
      id: "f9ae65b1cb63ed0a2f249b75a6f9d0fc",
      agent: "Muse Code",
      label: "Muse Code - Muse Ember 1.1 (Max)",
      index: 0.459441226783969,
      frontierCode: 0.275521464646465,
      terminalBench: 0.48989898989899,
      sweAtlas: 0.612903225806452,
      costUsd: 0.07741274074281282,
      wallTimeSeconds: 1219.77244939991,
      totalTokens: 12882225.2602504,
    },
    {
      id: "d04b23380964b9c6f01543ad9c6ae5cf",
      agent: "ZCode",
      label: "ZCode - GLM-5.3-Flash (Max)",
      index: 0.368214624742044,
      frontierCode: 0.175106565656566,
      terminalBench: 0.383838383838384,
      sweAtlas: 0.545698924731183,
      costUsd: 0.5437107267431323,
      wallTimeSeconds: 2733.91591805148,
      totalTokens: 15223140.0042088,
    },
    {
      id: "aa-v21-perplexity-cli-gemini-4-carbon-opus-5-5-critic",
      agent: "Perplexity CLI",
      label: "Perplexity CLI - Gemini 4 Carbon (high) + Claude Opus 5.5 critic (max)",
      index: 0.6,
      frontierCode: 0.46,
      terminalBench: 0.68,
      sweAtlas: 0.67,
      costUsd: 10.92,
      wallTimeSeconds: 3522,
      totalTokens: 16800000,
      scorePrecision: "whole-percent",
    },
    {
      id: "aa-v21-github-copilot-mai-code-2-1-max",
      agent: "GitHub Copilot",
      label: "GitHub Copilot - MAI Code 2.1 (Max)",
      index: 0.53,
      frontierCode: 0.39,
      terminalBench: 0.54,
      sweAtlas: 0.68,
      costUsd: 0.52,
      wallTimeSeconds: 2232,
      totalTokens: 10400000,
      scorePrecision: "whole-percent",
    },
    {
      id: "aa-v21-github-copilot-mai-code-2",
      agent: "GitHub Copilot",
      label: "GitHub Copilot - MAI Code 2",
      index: 0.39,
      frontierCode: 0.34,
      terminalBench: 0.27,
      sweAtlas: 0.56,
      costUsd: 0.5,
      wallTimeSeconds: 2118,
      totalTokens: 10900000,
      scorePrecision: "whole-percent",
    },
    {
      id: "aa-v21-dsh-deepseek-v4-1-flash-1214-max",
      agent: "DSH",
      label: "DSH - DeepSeek V4.1 Flash 1214 (Max)",
      index: 0.49,
      frontierCode: 0.29,
      terminalBench: 0.54,
      sweAtlas: 0.63,
      costUsd: 0.43,
      wallTimeSeconds: 1164,
      totalTokens: 15700000,
      scorePrecision: "whole-percent",
    },
    {
      id: "aa-v21-mistral-vibe-mistral-5-flash-max",
      agent: "Mistral Vibe",
      label: "Mistral Vibe - Mistral 5 Flash (Max)",
      index: 0.43,
      frontierCode: 0.2,
      terminalBench: 0.49,
      sweAtlas: 0.59,
      costUsd: 0.69,
      wallTimeSeconds: 2280,
      totalTokens: 17300000,
      scorePrecision: "whole-percent",
    },
    {
      id: "aa-v21-mistral-vibe-mistral-5-nano-max",
      agent: "Mistral Vibe",
      label: "Mistral Vibe - Mistral 5 Nano (Max)",
      index: 0.32,
      frontierCode: 0.19,
      terminalBench: 0.26,
      sweAtlas: 0.49,
      costUsd: 0.36,
      wallTimeSeconds: 2250,
      totalTokens: 17500000,
      scorePrecision: "whole-percent",
    },
  ];

export interface AaCodingAgentBranding {
  creatorId: string;
  creatorName: string;
  color: string;
  providerDisplay: string;
}

const AA_AGENT_BRANDING_MAP: Record<string, AaCodingAgentBranding> = {
  "GitHub Copilot": {
    creatorId: "github",
    creatorName: "GitHub",
    color: "#181717",
    providerDisplay: "[GitHub]",
  },
  "Antigravity CLI": {
    creatorId: "google",
    creatorName: "Google",
    color: "#34A853",
    providerDisplay: "(Google)",
  },
  "Claude Code": {
    creatorId: "anthropic",
    creatorName: "Anthropic",
    color: "#CC785C",
    providerDisplay: "[Anthropic]",
  },
  "Devin Fusion CLI": {
    creatorId: "cognition",
    creatorName: "Cognition",
    color: "#2200FF",
    providerDisplay: "[Cognition]",
  },
  Codex: {
    creatorId: "openai",
    creatorName: "OpenAI",
    color: "#10A37F",
    providerDisplay: "[OpenAI]",
  },
  "Muse Code": {
    creatorId: "meta",
    creatorName: "Meta",
    color: "#0084FF",
    providerDisplay: "[Meta]",
  },
  "Kimi Code CLI": {
    creatorId: "kimi",
    creatorName: "Moonshot AI",
    color: "#047AFE",
    providerDisplay: "(Moonshot AI)",
  },
  "Grok Build": {
    creatorId: "spacexai",
    creatorName: "SpaceXAI",
    color: "#736CD3",
    providerDisplay: "(SpaceXAI)",
  },
  OpenCode: {
    creatorId: "zai",
    creatorName: "Z.ai",
    color: "#1C7FF8",
    providerDisplay: "(Z.ai)",
  },
  ZCode: {
    creatorId: "zai",
    creatorName: "Z AI",
    color: "#1C7FF8",
    providerDisplay: "(Z.ai)",
  },
  "Mistral Vibe": {
    creatorId: "mistral",
    creatorName: "Mistral AI",
    color: "#F32E02",
    providerDisplay: "(Mistral)",
  },
  "DeepSeek Harness": {
    creatorId: "deepseek",
    creatorName: "DeepSeek",
    color: "#2243E6",
    providerDisplay: "(DeepSeek)",
  },
  DSH: {
    creatorId: "deepseek",
    creatorName: "DeepSeek",
    color: "#2243E6",
    providerDisplay: "(DeepSeek)",
  },
  "Perplexity CLI": {
    creatorId: "perplexity",
    creatorName: "Perplexity",
    color: "#1B818E",
    providerDisplay: "[Perplexity]",
  },
  Mirror: {
    creatorId: "reflection",
    creatorName: "Reflection",
    color: "#1A5428",
    providerDisplay: "(reflection)",
  },
};

export function resolveAaCodingAgentBranding(
  row: Pick<ArtificialAnalysisCodingAgentLeaderboardRow, "agent" | "label">
): AaCodingAgentBranding {
  if (row.label.includes("Qwen3.8")) {
    return {
      creatorId: "alibaba",
      creatorName: "Alibaba",
      color: "#FF7018",
      providerDisplay: "[Alibaba]",
    };
  }
  if (row.label.includes("Step 5")) {
    return {
      creatorId: "stepfun",
      creatorName: "StepFun",
      color: "#00F5E7",
      providerDisplay: "(StepFun)",
    };
  }
  return (
    AA_AGENT_BRANDING_MAP[row.agent] ?? {
      creatorId: row.agent.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      creatorName: row.agent,
      color: "#64748B",
      providerDisplay: `(${row.agent})`,
    }
  );
}

export function formatAaWallTimeDisplay(wallTimeSeconds: number): string {
  const minutes = wallTimeSeconds / 60;
  return minutes >= 60 ? `${(minutes / 60).toFixed(1)}h` : `${minutes.toFixed(1)}m`;
}

export function formatAaCostUsdDisplay(costUsd: number | null): string | undefined {
  if (costUsd == null) return undefined;
  return costUsd < 0.01 ? `$${costUsd.toFixed(3)}` : `$${costUsd.toFixed(2)}`;
}

export interface AaCodingAgentChartEntry {
  name: string;
  creator: string;
  value: number;
  label: string;
  color: string;
}

export interface AaCodingAgentSummaryCardData {
  items: AaCodingAgentChartEntry[];
  allItems: AaCodingAgentChartEntry[];
}

function configurationForRow(
  row: Pick<ArtificialAnalysisCodingAgentLeaderboardRow, "agent" | "label">
) {
  const prefix = `${row.agent} - `;
  return row.label.startsWith(prefix) ? row.label.slice(prefix.length) : row.label;
}

/**
 * Builds the 3 top coding-agent summary datasets (Coding Agent Index, Time per Task, Cost per Task)
 * directly from the published AA v2.1 leaderboard rows. Default `items` spotlight the Top 10
 * overall Index leaders while `allItems` exposes all available measured configurations in filters.
 */
export function buildAaCodingAgentSummaryCardDatasets(
  rows: readonly ArtificialAnalysisCodingAgentLeaderboardRow[] = ARTIFICIAL_ANALYSIS_CODING_AGENT_LEADERBOARD
): {
  index: AaCodingAgentSummaryCardData;
  time: AaCodingAgentSummaryCardData;
  cost: AaCodingAgentSummaryCardData;
} {
  const rankedByIndex = [...rows].sort((a, b) => b.index - a.index);
  const top10Ids = new Set(rankedByIndex.slice(0, 10).map((row) => row.id));

  const toEntry = (
    row: ArtificialAnalysisCodingAgentLeaderboardRow,
    value: number,
    label: string
  ): AaCodingAgentChartEntry => {
    const branding = resolveAaCodingAgentBranding(row);
    return {
      name: `${row.agent}\n${configurationForRow(row)}`,
      creator: branding.creatorId,
      value,
      label,
      color: branding.color,
    };
  };

  const indexAll = rankedByIndex.map((row) =>
    toEntry(row, Number((row.index * 100).toFixed(2)), `${Math.round(row.index * 100)}`)
  );

  const rankedByTime = [...rows].sort((a, b) => a.wallTimeSeconds - b.wallTimeSeconds);
  const timeAll = rankedByTime.map((row) =>
    toEntry(
      row,
      Number((row.wallTimeSeconds / 60).toFixed(2)),
      formatAaWallTimeDisplay(row.wallTimeSeconds)
    )
  );

  const rankedByCost = rows
    .filter(
      (row): row is ArtificialAnalysisCodingAgentLeaderboardRow & { costUsd: number } =>
        row.costUsd !== null
    )
    .sort((a, b) => a.costUsd - b.costUsd);
  const costAll = rankedByCost.map((row) =>
    toEntry(row, Number(row.costUsd.toFixed(4)), formatAaCostUsdDisplay(row.costUsd) ?? "")
  );

  const isTop10Name = new Set(
    rankedByIndex
      .filter((row) => top10Ids.has(row.id))
      .map((row) => `${row.agent}\n${configurationForRow(row)}`)
  );

  return {
    index: {
      items: indexAll.filter((entry) => isTop10Name.has(entry.name)),
      allItems: indexAll,
    },
    time: {
      items: timeAll.filter((entry) => isTop10Name.has(entry.name)),
      allItems: timeAll,
    },
    cost: {
      items: costAll.filter((entry) => isTop10Name.has(entry.name)),
      allItems: costAll,
    },
  };
}

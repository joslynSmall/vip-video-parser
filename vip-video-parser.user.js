// ==UserScript==
// @name              VIP视频解析
// @namespace         video_vip
// @version           1.9.1
// @description       解析当前视频，支持自动过滤流内广告、跳过片段、进度记忆及腾讯视频连续播放。
// @author            joslyn
// @license           GPL-3.0-or-later
// @homepageURL       https://github.com/joslynSmall/vip-video-parser
// @supportURL        https://github.com/joslynSmall/vip-video-parser/issues
// @match             *://v.qq.com/x/page/*
// @match             *://v.qq.com/x/cover/*
// @match             *://v.qq.com/tv/*
// @match             *://*.iqiyi.com/v_*
// @match             *://*.iqiyi.com/a_*
// @match             *://*.iqiyi.com/w_*
// @match             *://*.iq.com/play/*
// @match             *://*.youku.com/v_*
// @match             *://*.youku.com/video*
// @match             *://*.youku.com/*?vid=*
// @match             *://*.mgtv.com/b/*
// @match             *://*.tudou.com/v_*
// @match             *://tv.sohu.com/v/*
// @match             *://*.bilibili.com/video/*
// @match             *://*.bilibili.com/bangumi/play/*
// @match             *://v.pptv.com/show/*
// @match             *://vip.pptv.com/show/*
// @match             *://www.wasu.cn/Play/show/*
// @match             *://*.le.com/ptv/vplay/*
// @match             *://*.acfun.cn/v/*
// @match             *://*.acfun.cn/bangumi/*
// @match             *://*.1905.com/play/*
// @match             *://m.v.qq.com/x/m/*
// @match             *://m.v.qq.com/*
// @match             *://m.iqiyi.com/*
// @match             *://m.iqiyi.com/v_*
// @match             *://m.youku.com/video/*
// @match             *://m.youku.com/alipay_*
// @match             *://m.mgtv.com/b/*
// @match             *://m.tv.sohu.com/v/*
// @match             *://m.tv.sohu.com/album/*
// @match             *://m.pptv.com/show/*
// @match             *://m.bilibili.com/anime/*
// @match             *://m.bilibili.com/video/*
// @match             *://m.bilibili.com/bangumi/play/*
// @match             *://*.1ljx.com/_player/*
// @match             *://aibox.eu.org/*
// @match             *://*.aibox.eu.org/*
// @run-at            document-start
// @early-start
// @grant             none
// @charset           UTF-8
// @compatible        firefox
// @compatible        chrome
// @compatible        opera safari edge
// ==/UserScript==

// ---------------------------------------------------------------------------
// VIP视频解析脚本 (v1.9.1)
// 支持全网主流视频站VIP解析、m3u8流内广告自动过滤、片头片尾多片段跳过、十集进度FIFO记忆、腾讯选集自动同步与弹幕自愈。
// ---------------------------------------------------------------------------

const SCRIPT_VERSION = "1.9.1";
const PARSE_URL = "https://aibox.eu.org/?url=";

// 可调开关：
//   LOCK_MEDIA_PROTOTYPE      在原型上锁死 volume/muted。这是治本的一招，
//                             关掉它就只能退回"发现-静音-被改回"的被动模式。
//   BLOCK_OFFICIAL_PLAY       解析期间直接让官方 media.play() 失败（更硬，
//                             副作用是本页面其它媒体也放不了）。
//   NEUTRALIZE_OFFICIAL_FRAMES 无条件清空播放器容器里的官方 iframe。
//                             关闭时仍会在"顶层没有任何可达媒体"时自动触发。
const LOCK_MEDIA_PROTOTYPE = true;
const BLOCK_OFFICIAL_PLAY = false;
const NEUTRALIZE_OFFICIAL_FRAMES = false;

// 「设置」面板里两个开关的默认值。只影响第一次打开该站点时的初始状态，
// 之后以你在面板里的选择为准（按站点记在 localStorage 里）。
const DEFAULT_AUTO_PARSE = false;
const DEFAULT_AUTO_PLAY = false;

// 直连播放器地址。上游 jx.1ljx.com/_player/ 现已 302 重定向到 aibox.eu.org，
// aibox.eu.org 直接渲染新版播放器（SoPlayer / ArtPlayer），外层由我们的 iframe
// 提供 allow="autoplay; encrypted-media; fullscreen"，直连可省去一次重定向。
// 若哪天上游换了域名，改这里即可。
const DIRECT_PLAYER_URL = "https://aibox.eu.org/?url=";

// 播放器端（子）脚本的作用域判定。脚本被 @include 到播放器源之后，
// 靠域名与路径区分"我在播放器页里"还是"我在视频站页里"。
const PLAYER_HOST_SUFFIX = "1ljx.com";
const PLAYER_PATH_PREFIX = "/_player";
const AIBOX_HOST_SUFFIX = "aibox.eu.org";

// 父页面(视频站) <-> 播放器页 postMessage 的命名空间，避免和站点自己的消息撞车
const MSG_FROM_PLAYER = "vip-jx-player";
const MSG_FROM_PARENT = "vip-jx-parent";

const DEFAULT_KEEP_FULLSCREEN = false;
const DEFAULT_AUTO_SKIP_ADS = true;
const LEGACY_SKIP_STORE_KEY = "vip_jx_skip_v1";
const SEGMENTS_STORE_KEY = "vip_jx_segments_v1";
const PROGRESS_STORE_KEY = "vip_jx_progress_v1";
const PROGRESS_LIMIT = 10;
const PROGRESS_REPORT_SECONDS = 3;

// 自动解析在页面就绪后等多久才动手（毫秒），给官方播放器一点加载时间
const AUTO_PARSE_DELAY = 1500;

// 靠边自动缩进
const DEFAULT_AUTO_HIDE = true;
const DEFAULT_AUTO_HIDE_DELAY = 3;   // 「完全展现时间」默认几秒
const AUTO_HIDE_DELAY_MIN = 1;
const AUTO_HIDE_DELAY_MAX = 60;

// 鼠标热区：进入左侧 EDGE_ZONE_X 像素内、且纵向落在按钮上下各 EDGE_ZONE_Y 像素内，
// 按钮就滑出来。HOVER_ZONE_X 是展开后按钮可能覆盖到的横向范围，用来判断"鼠标是否在按钮上"。
const EDGE_ZONE_X = 44;
const EDGE_ZONE_Y = 90;
const HOVER_ZONE_X = 300;

const SETTINGS_KEY = "vip_jx_settings_v1";

// 父页面和播放器共用规则；时间均为秒，-1 仅表示片段结束到视频结尾。
const playbackRules = (function () {
    function isActiveSegment(segment) {
        return !!segment && segment.marked === true &&
            Number.isFinite(segment.start) && segment.start >= 0 &&
            (segment.end === -1 ? segment.start > 0 :
                Number.isFinite(segment.end) && segment.end > segment.start);
    }

    function skipTarget(segments, time, duration) {
        const ordered = segments.filter(isActiveSegment).slice().sort((a, b) => a.start - b.start);
        let target = time;
        let matched = false;
        for (const segment of ordered) {
            const end = segment.end === -1 ? duration : Math.min(segment.end, duration);
            if (target >= segment.start && target < end) {
                matched = true;
                target = end;
                if (segment.end === -1) return -1;
            }
        }
        return matched ? target : null;
    }

    function migrateSegments(legacy, settings) {
        const result = {};
        Object.entries(legacy).forEach(([key, value]) => {
            if (!value || typeof value !== "object") return;
            const segments = [];
            if (settings.skipIntro && Number.isFinite(value.introEnd) && value.introEnd > 0) {
                segments.push({id: "legacy-intro", start: 0, end: value.introEnd, marked: true});
            }
            if (settings.skipOutro && Number.isFinite(value.outroStart) && value.outroStart > 0) {
                segments.push({id: "legacy-outro", start: value.outroStart, end: -1, marked: true});
            }
            if (segments.length) result[key] = segments;
        });
        return result;
    }

    function rememberProgress(records, key, time) {
        const result = records.map((record) => ({key: record.key, time: record.time}));
        const existing = result.find((record) => record.key === key);
        if (existing) {
            existing.time = time;
        } else if (time > 0) {
            result.push({key: key, time: time});
        }
        return result.slice(-PROGRESS_LIMIT);
    }

    return {
        isActiveSegment: isActiveSegment,
        skipTarget: skipTarget,
        migrateSegments: migrateSegments,
        rememberProgress: rememberProgress
    };
})();

const util = (function () {
    return {
        findTargetEle(selector) {
            return new Promise((resolve, reject) => {
                const el = document.querySelector(selector);
                if (el) {
                    resolve(el);
                    return;
                }
                let tryTime = 0;
                const maxTryTime = 120;
                const timer = setInterval(() => {
                    const el = document.querySelector(selector);
                    if (el) {
                        clearInterval(timer);
                        resolve(el);
                        return;
                    }
                    if ((++tryTime) === maxTryTime) {
                        clearInterval(timer);
                        reject(new Error("findTargetEle timeout: " + selector));
                    }
                }, 500);
            });
        }
    };
})();

const superVip = (function () {
    const iframeWrapperClass = "vip_jx_iframe_wrapper";
    const NATIVE_PLAY = HTMLMediaElement.prototype.play;
    const GUARD_EVENTS = ["play", "playing", "volumechange", "loadeddata", "canplay", "durationchange", "loadstart"];

    let fullscreenCleanupBound = false;
    let wrapper = null;
    let iframe = null;
    let maintainTimer = null;
    let audioWatchTimer = null;
    let maintainPass = 0;
    let hrefTimer = null;
    let playingHref = "";
    let pendingHref = "";
    let starting = false;
    let engaged = false;
    let mediaGuardBound = false;
    let mediaObserver = null;
    let playBlocked = false;
    let settings = {
        autoParse: DEFAULT_AUTO_PARSE,
        autoPlay: DEFAULT_AUTO_PLAY,
        autoHide: DEFAULT_AUTO_HIDE,
        autoHideDelay: DEFAULT_AUTO_HIDE_DELAY,
        keepFullscreen: DEFAULT_KEEP_FULLSCREEN,
        autoSkipAds: DEFAULT_AUTO_SKIP_ADS
    };
    let controlsApi = null;
    // 播放器端最近一次握手用的 window 引用。解析器在 aibox 模式下是两层 iframe，
    // 父页面 postMessage 到不了孙子，所以只能记住 event.source 直接回它。
    let playerSource = null;
    let playerAlive = false;
    let playbackId = createPlaybackId();
    let completedPlaybackId = "";
    let nextEpisodeTimer = null;
    let settingsOpen = false;
    let previousPlayback = null;
    let progressUpdatedForPlayback = false;
    let fullscreenRequestPending = false;
    let wrapperPositionFrame = 0;
    let playerDuration = 0;

    const mediaCache = new Set();
    const lockedRealms = [];
    const guardedDocs = [];

    const playerContainers = [
        {host: "v.qq.com", container: "#mod_player,#player-container,.container-player", displayNodes: ["#mask_layer", ".mod_vip_popup", ".panel-tip-pay"]},
        {host: "m.v.qq.com", container: ".mod_player,#player", displayNodes: [".mod_vip_popup", "[class^=app_],[class^=app-],[class*=_app_],[class*=-app-],[class$=_app],[class$=-app]", "div[dt-eid=open_app_bottom]", "div.video_function.video_function_new", "a[open-app]", "section.mod_source", "section.mod_box.mod_sideslip_h.mod_multi_figures_h,section.mod_sideslip_privileges,section.mod_game_rec"]},
        {host: "w.mgtv.com", container: "#mgtv-player-wrap"},
        {host: "www.mgtv.com", container: "#mgtv-player-wrap"},
        {host: "m.mgtv.com", container: ".video-area", displayNodes: ["div.adFixedContain,div.ad-banner,div.m-list-graphicxcy.fstp-mark", "div[class^=mg-app],div#comment-id.video-comment div.ft,div.bd.clearfix,div.v-follower-info", "div.ht.mgui-btn.mgui-btn-nowelt", "div.personal", "div[data-v-41c9a64e]"]},
        {host: "www.bilibili.com", container: "#player_module,#bilibiliPlayer,#bilibili-player"},
        {host: "m.bilibili.com", container: ".player-wrapper,.player-container,.mplayer"},
        {host: "www.iqiyi.com", container: "#areaLeftContainer,#outlayer,.iqp-player-videolayer", displayNodes: ["#playerPopup", "#vipCoversBox", "div.iqp-player-vipmask", "div.iqp-player-paymask", "div.iqp-player-loginmask", "div[class^=qy-header-login-pop]", ".covers_cloudCover__ILy8R", "#videoContent > div.loading_loading__vzq4j", ".iqp-player-guide", "#player-loading-layer", ".player_outer_video"], cleanupNodes: ["#player-loading-layer", ".player_outer_video"]},
        {host: "m.iqiyi.com", container: ".m-video-player-wrap, .iqp-player-videolayer", displayNodes: ["div.m-iqyGuide-layer", "a[down-app-android-url]", "div.iqp-player-vipmask", ".loading_loading__vzq4j", "[name=m-extendBar]", "[class*=ChannelHomeBanner]", "section.m-hotWords-bottom"]},
        {host: "www.iq.com", container: ".intl-video-wrap"},
        {host: "v.youku.com", container: ".player-container,#ykPlayer,#playerMouseWheel", displayNodes: ["#iframaWrapper", "#video_side_cashier", ".secondary-container.video_side_cashier_wrapper", "#youku-dashboard"], cleanupNodes: ["#youku-dashboard > div.kui-dashboard-dashboard-panel", "#youku-dashboard > div.kui-dashboard-dashboard-background", "#youku-dashboard > div.kui-dashboard-bar-container", "#youku-dashboard > div.kui-dashboard-timer-container", "#video_side_cashier", ".secondary-container.video_side_cashier_wrapper"]},
        {host: "m.youku.com", container: "#playerMouseWheel,.h5-detail-player"},
        {host: "tv.sohu.com", container: "#player"},
        {host: "film.sohu.com", container: "#playerWrap"},
        {host: "www.le.com", container: "#le_playbox"},
        {host: "video.tudou.com", container: ".td-playbox"},
        {host: "v.pptv.com", container: "#pptv_playpage_box"},
        {host: "vip.pptv.com", container: ".w-video"},
        {host: "www.wasu.cn", container: "#flashContent"},
        {host: "www.acfun.cn", container: "#player"},
        {host: "vip.1905.com", container: "#player,#vodPlayer"},
        {host: "www.1905.com", container: "#player,#vodPlayer"}
    ];

    function buildParseUrl(href) {
        // 必须编码：页面 URL 里常带 ?p=2&t=30 这类参数，不编码会被解析服务当成自己的参数截断
        if (settings.autoPlay && DIRECT_PLAYER_URL) {
            // 绕开 aibox 以获得 autoplay 权限。url 参数只编码一次；
            // 多编码一层时视频仍能播放，但弹幕服务收到的不是有效视频地址。
            return DIRECT_PLAYER_URL + encodeURIComponent(href);
        }
        return PARSE_URL + encodeURIComponent(href);
    }

    function createPlaybackId() {
        return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
    }

    // 重载解析器时统一清理旧握手与切集状态，旧文档的延迟消息不能作用于新一集。
    function loadParser(href) {
        clearTimeout(hrefTimer);
        clearTimeout(nextEpisodeTimer);
        previousPlayback = playerSource ? {
            source: playerSource, playbackId: playbackId, href: playingHref,
            completed: completedPlaybackId === playbackId
        } : null;
        playingHref = href;
        pendingHref = "";
        playerSource = null;
        playerAlive = false;
        progressUpdatedForPlayback = false;
        playbackId = createPlaybackId();
        completedPlaybackId = "";
        iframe.src = buildParseUrl(href);
        if (controlsApi) {
            controlsApi.renderSettings();
        }
    }

    function applyInlineStyles(element, styles) {
        Object.entries(styles || {}).forEach(([propertyName, propertyValue]) => {
            if (propertyValue === undefined || propertyValue === null || propertyValue === "") {
                return;
            }
            element.style[propertyName] = propertyValue;
        });
    }

    function hideOverlays(playerNode) {
        const selectors = [...new Set((playerNode.displayNodes || []).concat(playerNode.cleanupNodes || []).filter(Boolean))];
        selectors.forEach((selector) => {
            document.querySelectorAll(selector).forEach((node) => {
                node.style.setProperty("display", "none", "important");
                node.style.setProperty("opacity", "0", "important");
                node.style.setProperty("pointer-events", "none", "important");
            });
        });
    }

    function sleep(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    function containerSignature(container) {
        const rect = container.getBoundingClientRect();
        return [
            Math.round(rect.width),
            Math.round(rect.height),
            container.childElementCount,
            container.querySelectorAll("video, audio").length
        ].join(":");
    }

    async function waitForSettle(playerNode) {
        const first = await util.findTargetEle(playerNode.container);
        const deadline = Date.now() + 12000;
        let current = first;
        let signature = containerSignature(current);
        let href = window.location.href;
        let stableSince = Date.now();
        while (Date.now() < deadline) {
            await sleep(400);
            current = document.querySelector(playerNode.container) || current;
            const nextSignature = containerSignature(current);
            const nextHref = window.location.href;
            if (nextSignature !== signature || nextHref !== href) {
                signature = nextSignature;
                href = nextHref;
                stableSince = Date.now();
                continue;
            }
            const rect = current.getBoundingClientRect();
            if (rect.width > 80 && rect.height > 80 && Date.now() - stableSince >= 1200) {
                return current;
            }
        }
        return document.querySelector(playerNode.container) || first;
    }

    // -----------------------------------------------------------------------
    // 识别
    // -----------------------------------------------------------------------

    // 用鸭子类型而不是 instanceof：既要跨 realm 可用，也要能认出
    // 继承 HTMLVideoElement 的自定义元素（如 B 站的 bwp-video）
    function isMedia(node) {
        return !!node && node.nodeType === 1 &&
            typeof node.pause === "function" &&
            typeof node.play === "function" &&
            "currentTime" in node &&
            "volume" in node;
    }

    function isOurFrame(frame) {
        if (!frame || frame === iframe) {
            return true;
        }
        try {
            return frame.closest("." + iframeWrapperClass) !== null;
        } catch (e) {
            return false;
        }
    }

    function isOurs(media) {
        try {
            return media.closest("." + iframeWrapperClass) !== null;
        } catch (e) {
            return false;
        }
    }

    // -----------------------------------------------------------------------
    // 静音
    // -----------------------------------------------------------------------

    // 只关声音、不暂停。看门狗用这个，避免和站点的播放状态反复拉扯。
    function enforceQuiet(media) {
        if (!isMedia(media) || isOurs(media)) return;
        try { media.muted = true; } catch (e) {}
        try { media.volume = 0; } catch (e) {}
    }

    // 关声音 + 暂停。挂载和全量扫描时用。
    function silenceMedia(media) {
        if (!isMedia(media) || isOurs(media)) return;
        enforceQuiet(media);
        try { media.setAttribute("muted", ""); } catch (e) {}
        try { if (!media.paused) media.pause(); } catch (e) {}
    }

    // -----------------------------------------------------------------------
    // 遍历：穿透 shadow root
    // -----------------------------------------------------------------------

    function scanTree(root, onMedia, onShadow) {
        if (!root || typeof root.querySelectorAll !== "function") {
            return;
        }
        root.querySelectorAll("*").forEach((element) => {
            if (isMedia(element)) {
                onMedia(element);
            }
            if (element.shadowRoot) {
                if (onShadow) {
                    onShadow(element.shadowRoot);
                }
                scanTree(element.shadowRoot, onMedia, onShadow);
            }
        });
    }

    function collectMedia(root, out) {
        out = out || [];
        const push = (node) => {
            if (out.indexOf(node) === -1) {
                out.push(node);
            }
        };
        if (isMedia(root)) {
            push(root);
        }
        scanTree(root, push, null);
        return out;
    }

    // 顶层文档 + 所有同源子文档（跨域子文档读不到 contentDocument，自动跳过）
    function collectFromDocument(doc, out) {
        out = out || [];
        collectMedia(doc, out);
        doc.querySelectorAll("iframe").forEach((frame) => {
            if (isOurFrame(frame)) {
                return;
            }
            let sub = null;
            try {
                sub = frame.contentDocument || null;
            } catch (e) {
                sub = null;
            }
            if (sub) {
                collectFromDocument(sub, out);
            }
        });
        return out;
    }

    // -----------------------------------------------------------------------
    // 原型锁定：治本的一招
    // -----------------------------------------------------------------------

    // 在 HTMLMediaElement.prototype 上封掉 volume / muted 的写入口。
    // 这是整个 realm 共享的，元素藏在 shadow DOM（哪怕是 closed shadow root）
    // 里也一样管用 —— 站点执行 video.volume = 0.8 写进去的永远是 0。
    // 解析器在跨域 iframe 里，有独立的 realm，不受影响。
    function lockRealm(win) {
        if (!win) {
            return;
        }
        for (let i = 0; i < lockedRealms.length; i++) {
            if (lockedRealms[i].win === win) {
                return;
            }
        }
        let MediaEl = null;
        try {
            MediaEl = win.HTMLMediaElement;
        } catch (e) {
            return;
        }
        if (!MediaEl || !MediaEl.prototype) {
            return;
        }
        let volumeDesc = null;
        let mutedDesc = null;
        try {
            volumeDesc = Object.getOwnPropertyDescriptor(MediaEl.prototype, "volume");
            mutedDesc = Object.getOwnPropertyDescriptor(MediaEl.prototype, "muted");
        } catch (e) {
            return;
        }
        if (!volumeDesc || !volumeDesc.set || !mutedDesc || !mutedDesc.set) {
            return;
        }
        lockedRealms.push({win: win, MediaEl: MediaEl, volumeDesc: volumeDesc, mutedDesc: mutedDesc});
        if (!LOCK_MEDIA_PROTOTYPE) {
            return;
        }
        try {
            Object.defineProperty(MediaEl.prototype, "volume", {
                configurable: true,
                enumerable: true,
                get() {
                    return volumeDesc.get.call(this);
                },
                set() {
                    volumeDesc.set.call(this, 0);
                }
            });
            Object.defineProperty(MediaEl.prototype, "muted", {
                configurable: true,
                enumerable: true,
                get() {
                    return mutedDesc.get.call(this);
                },
                set() {
                    mutedDesc.set.call(this, true);
                }
            });
        } catch (e) {
        }
    }

    // 把该 realm 里已有的媒体立刻压下去（新元素靠原型锁自动生效）
    function silenceRealm(win) {
        let doc = null;
        try {
            doc = win.document;
        } catch (e) {
            return;
        }
        if (!doc) {
            return;
        }
        collectMedia(doc).forEach((media) => {
            mediaCache.add(media);
            silenceMedia(media);
        });
    }

    // 递归接管同源子 iframe：既锁它们的 realm，也挂事件守卫
    function syncRealms() {
        lockRealm(window);
        bindMediaGuardOn(document);
        document.querySelectorAll("iframe").forEach((frame) => {
            if (isOurFrame(frame)) {
                return;
            }
            let win = null;
            let sub = null;
            try {
                win = frame.contentWindow;
                sub = win && win.document;
            } catch (e) {
                win = null;
                sub = null;
            }
            if (!win || !sub) {
                return;
            }
            lockRealm(win);
            bindMediaGuardOn(sub);
            silenceRealm(win);
        });
    }

    function silenceOfficialMedia() {
        if (!engaged) {
            return;
        }
        syncRealms();
        collectFromDocument(document).forEach((media) => {
            mediaCache.add(media);
            silenceMedia(media);
        });
        enforceSilence();
    }

    // 400ms 轻量看门狗：只对已发现的元素重申静音，不做全量 DOM 扫描
    function enforceSilence() {
        if (!engaged) {
            return;
        }
        mediaCache.forEach((media) => {
            if (!media.isConnected) {
                mediaCache.delete(media);
                return;
            }
            enforceQuiet(media);
        });
    }

    // -----------------------------------------------------------------------
    // 事件守卫
    // -----------------------------------------------------------------------

    // 关键：shadow DOM 里的事件冒泡到 document 时 event.target 会被重定向成
    // shadow host，必须用 composedPath()[0] 才能拿到真正的 <video>。
    const guardHandler = (event) => {
        if (!engaged) {
            return;
        }
        let target = event.target;
        try {
            if (typeof event.composedPath === "function") {
                const path = event.composedPath();
                if (path && path.length && isMedia(path[0])) {
                    target = path[0];
                }
            }
        } catch (e) {
        }
        if (isMedia(target)) {
            mediaCache.add(target);
            silenceMedia(target);
        }
    };

    function bindMediaGuardOn(doc) {
        if (!doc || guardedDocs.indexOf(doc) !== -1) {
            return;
        }
        guardedDocs.push(doc);
        GUARD_EVENTS.forEach((type) => {
            doc.addEventListener(type, guardHandler, true);
        });
    }

    function bindMediaGuard() {
        if (mediaGuardBound) {
            return;
        }
        mediaGuardBound = true;
        bindMediaGuardOn(document);
    }

    function observeRoot(root) {
        if (!mediaObserver || !root) {
            return;
        }
        try {
            mediaObserver.observe(root, {childList: true, subtree: true});
        } catch (e) {
        }
    }

    // MutationObserver 默认不穿透 shadow root，所以每个新发现的 shadow root
    // 都要单独 observe 一份
    function bindMediaObserver() {
        if (mediaObserver) {
            return;
        }
        const pending = new Set();
        let flushTimer = null;
        const flush = () => {
            flushTimer = null;
            pending.forEach((node) => {
                if (isMedia(node)) {
                    mediaCache.add(node);
                    silenceMedia(node);
                }
                scanTree(node, (media) => {
                    mediaCache.add(media);
                    silenceMedia(media);
                }, (shadow) => observeRoot(shadow));
            });
            pending.clear();
        };
        const queue = (node) => {
            if (!node || node.nodeType !== 1) {
                return;
            }
            pending.add(node);
            if (!flushTimer) {
                flushTimer = setTimeout(flush, 80);
            }
        };
        mediaObserver = new MutationObserver((records) => {
            if (!engaged) {
                return;
            }
            records.forEach((record) => {
                record.addedNodes.forEach(queue);
            });
        });
        observeRoot(document.documentElement);
        scanTree(document, () => {
        }, (shadow) => observeRoot(shadow));
    }

    // -----------------------------------------------------------------------
    // 可选加强
    // -----------------------------------------------------------------------

    function blockOfficialPlay() {
        if (!BLOCK_OFFICIAL_PLAY || playBlocked) {
            return;
        }
        playBlocked = true;
        HTMLMediaElement.prototype.play = function () {
            if (engaged && !isOurs(this)) {
                return Promise.reject(new DOMException("blocked by vip parser", "NotAllowedError"));
            }
            return NATIVE_PLAY.apply(this, arguments);
        };
    }

    // 官方播放器装在 iframe 里时，事件守卫和原型锁都够不着。
    // 顶层完全找不到可达媒体 => 官方播放器几乎肯定在跨域 iframe 里，
    // 这时才把容器内的官方 iframe 清空（自己的解析 iframe 会跳过）。
    function neutralizeOfficialFrames(container) {
        if (!container) {
            return;
        }
        const forced = NEUTRALIZE_OFFICIAL_FRAMES;
        // 延迟几轮再判断，给慢加载的站内媒体留出出现的时间
        const auto = !forced && maintainPass >= 2 && collectFromDocument(document).length === 0;
        if (!forced && !auto) {
            return;
        }
        container.querySelectorAll("iframe").forEach((frame) => {
            if (isOurFrame(frame)) {
                return;
            }
            let sub = null;
            try {
                sub = frame.contentDocument || null;
            } catch (e) {
                sub = null;
            }
            if (sub) {
                collectMedia(sub).forEach(silenceMedia);
                return;
            }
            try {
                frame.src = "about:blank";
            } catch (e) {
            }
            try {
                frame.style.setProperty("display", "none", "important");
            } catch (e) {
            }
        });
    }

    // -----------------------------------------------------------------------
    // 布局与挂载
    // -----------------------------------------------------------------------

    function placeWrapper(container) {
        const rect = container.getBoundingClientRect();
        const height = Math.max(Math.round(rect.height) || 0, 180);
        applyInlineStyles(wrapper, {
            position: "fixed",
            top: rect.top + "px",
            left: rect.left + "px",
            width: rect.width + "px",
            height: height + "px",
            background: "#000",
            overflow: "hidden",
            zIndex: "2147483646"
        });
        applyInlineStyles(iframe, {
            width: "100%",
            height: "100%",
            border: "none",
            display: "block",
            background: "#000"
        });
    }

    function scheduleWrapperPosition() {
        if (!engaged || !wrapper || isWrapperFullscreen() || wrapperPositionFrame) return;
        wrapperPositionFrame = requestAnimationFrame(() => {
            wrapperPositionFrame = 0;
            if (!engaged || !wrapper || isWrapperFullscreen()) return;
            const playerNode = playerContainers.find((item) => item.host === window.location.host);
            const container = playerNode && document.querySelector(playerNode.container);
            if (container) placeWrapper(container);
        });
    }

    function isWrapperFullscreen() {
        return !!wrapper && document.fullscreenElement === wrapper;
    }

    async function togglePlayerFullscreen() {
        if (!wrapper || fullscreenRequestPending) return;
        const exiting = isWrapperFullscreen();
        if (!exiting && typeof wrapper.requestFullscreen !== "function") {
            showToast("当前浏览器不支持网页容器全屏");
            return;
        }
        fullscreenRequestPending = true;
        // wrapper 自创建起就在 body 中，进出全屏均不能搬动含 iframe 的 DOM。
        try {
            if (exiting) await document.exitFullscreen();
            else await wrapper.requestFullscreen();
        } catch (e) {
            showToast("未能进入全屏，请再次点击播放器全屏按钮");
        } finally {
            fullscreenRequestPending = false;
            if (!isWrapperFullscreen()) {
                const playerNode = playerContainers.find((item) => item.host === window.location.host);
                if (playerNode) maintain(playerNode);
            }
            pushConfigToPlayer();
        }
    }

    function mountPlayer(playerNode, container) {
        engaged = true;
        hideOverlays(playerNode);
        bindMediaGuard();
        bindMediaObserver();
        blockOfficialPlay();
        silenceOfficialMedia();
        neutralizeOfficialFrames(container);
        if (!wrapper) {
            wrapper = document.createElement("div");
            wrapper.className = iframeWrapperClass;
            iframe = document.createElement("iframe");
            iframe.frameBorder = "0";
            iframe.allow = "autoplay; encrypted-media; fullscreen";
            iframe.allowFullscreen = true;
            iframe.referrerPolicy = "no-referrer";
            loadParser(window.location.href);
            wrapper.appendChild(iframe);
            document.body.appendChild(wrapper);
        }
        if (!isWrapperFullscreen() && !fullscreenRequestPending) {
            placeWrapper(container);
        }
        pushConfigToPlayer();
        if (controlsApi) {
            controlsApi.renderSettings();
        }
    }

    function maintain(playerNode) {
        const container = document.querySelector(playerNode.container);
        if (!container || !wrapper) {
            return;
        }
        maintainPass++;
        hideOverlays(playerNode);
        silenceOfficialMedia();
        neutralizeOfficialFrames(container);
        if (!isWrapperFullscreen() && !fullscreenRequestPending) {
            placeWrapper(container);
        }
        if (iframe && window.location.href !== playingHref && pendingHref !== window.location.href) {
            pendingHref = window.location.href;
            clearTimeout(hrefTimer);
            hrefTimer = setTimeout(() => {
                if (!iframe || window.location.href !== pendingHref) {
                    return;
                }
                loadParser(pendingHref);
            }, 1200);
        }
    }

    function begin(playerNode, startButton) {
        if (starting) {
            return;
        }
        if (wrapper) {
            const container = document.querySelector(playerNode.container);
            if (!container) {
                startButton.title = "还没找到播放器，等页面出来后再点";
                return;
            }
            loadParser(window.location.href);
            mountPlayer(playerNode, container);
            return;
        }
        starting = true;
        startButton.disabled = true;
        startButton.textContent = "等待";
        waitForSettle(playerNode).then((container) => {
            mountPlayer(playerNode, container);
            if (!maintainTimer) {
                maintainTimer = setInterval(() => maintain(playerNode), 1500);
            }
            if (!audioWatchTimer) {
                audioWatchTimer = setInterval(() => enforceSilence(), 400);
            }
            if (!fullscreenCleanupBound) {
                document.addEventListener("fullscreenchange", () => {
                    hideOverlays(playerNode);
                    if (document.fullscreenElement && settingsOpen && controlsApi) {
                        controlsApi.setPanelOpen(false);
                    }
                    if (!document.fullscreenElement) maintain(playerNode);
                    pushConfigToPlayer();
                });
                window.addEventListener("scroll", scheduleWrapperPosition, {capture: true, passive: true});
                window.addEventListener("resize", scheduleWrapperPosition, {passive: true});
                fullscreenCleanupBound = true;
            }
            startButton.textContent = "解析";
            startButton.title = "重新解析当前页面";
        }).catch(() => {
            startButton.textContent = "解析";
            startButton.title = "还没找到播放器，等页面出来后再点";
        }).finally(() => {
            starting = false;
            startButton.disabled = false;
        });
    }

    // -----------------------------------------------------------------------
    // 还原官方播放器（控制台调用 __vipJx.restore()）
    // -----------------------------------------------------------------------

    function restoreOfficial() {
        engaged = false;
        clearInterval(maintainTimer);
        clearInterval(audioWatchTimer);
        maintainTimer = null;
        audioWatchTimer = null;
        maintainPass = 0;
        clearTimeout(hrefTimer);
        clearTimeout(nextEpisodeTimer);
        playerAlive = false;
        playerSource = null;
        playbackId = createPlaybackId();
        completedPlaybackId = "";
        if (wrapper && wrapper.parentNode) {
            wrapper.parentNode.removeChild(wrapper);
        }
        wrapper = null;
        iframe = null;
        playingHref = "";
        pendingHref = "";
        if (mediaObserver) {
            mediaObserver.disconnect();
            mediaObserver = null;
        }
        lockedRealms.forEach((entry) => {
            // 只有顶层 realm 的 play 被改过，子 realm 保持原样（避免跨 realm 调用原生方法）
            if (entry.win === window) {
                try {
                    entry.MediaEl.prototype.play = NATIVE_PLAY;
                } catch (e) {
                }
            }
            try {
                Object.defineProperty(entry.MediaEl.prototype, "volume", entry.volumeDesc);
                Object.defineProperty(entry.MediaEl.prototype, "muted", entry.mutedDesc);
            } catch (e) {
            }
            try {
                collectMedia(entry.win.document).forEach((media) => {
                    try {
                        entry.mutedDesc.set.call(media, false);
                    } catch (e) {
                    }
                    try {
                        entry.volumeDesc.set.call(media, 1);
                    } catch (e) {
                    }
                });
            } catch (e) {
            }
        });
        lockedRealms.length = 0;
        mediaCache.clear();
        console.info("[VIP解析] 已还原官方播放器，请手动点播放。");
    }

    // -----------------------------------------------------------------------
    // 诊断（控制台调用 __vipJx.diagnose()）
    // -----------------------------------------------------------------------

    function diagnose() {
        const media = [];
        const collect = (doc, realm) => {
            collectMedia(doc).forEach((item) => {
                media.push({
                    realm: realm,
                    tag: item.tagName,
                    muted: item.muted,
                    volume: item.volume,
                    paused: item.paused,
                    ours: isOurs(item),
                    src: String(item.currentSrc || item.src || "").slice(0, 90)
                });
            });
        };
        collect(document, "top");
        const frames = [];
        document.querySelectorAll("iframe").forEach((frame, index) => {
            let sameOrigin = false;
            try {
                sameOrigin = !!frame.contentDocument;
            } catch (e) {
                sameOrigin = false;
            }
            const info = {
                index: index,
                sameOrigin: sameOrigin,
                ours: isOurFrame(frame),
                src: String(frame.src || "").slice(0, 90)
            };
            frames.push(info);
            if (sameOrigin) {
                collect(frame.contentDocument, "iframe#" + index);
            }
        });
        const unreachable = frames.filter((item) => !item.sameOrigin && !item.ours).length;
        console.info("[VIP解析] engaged=" + engaged +
            " 已锁 realm=" + lockedRealms.length +
            " 缓存媒体=" + mediaCache.size +
            " 不可达 iframe=" + unreachable);
        console.table(media);
        console.table(frames);
        if (media.length === 0 && unreachable > 0) {
            console.warn("[VIP解析] 顶层找不到任何 <video>，但存在跨域 iframe ——" +
                "官方播放器很可能就在里面。可把 NEUTRALIZE_OFFICIAL_FRAMES 改为 true 后重装。");
        }
        return {media: media, frames: frames};
    }

    // 单次请求单独监听，避免切集后收到旧播放器的诊断结果。
    function diagnosePlayer() {
        if (!engaged || !iframe) {
            return Promise.resolve({error: "player-not-active", parentVersion: SCRIPT_VERSION});
        }
        const target = playerSource || iframe.contentWindow;
        const session = playbackId;
        const href = playingHref;
        const requestId = createPlaybackId();
        return new Promise((resolve) => {
            let timer;
            const finish = (result) => {
                window.removeEventListener("message", onMessage);
                clearTimeout(timer);
                resolve(Object.assign({parentVersion: SCRIPT_VERSION}, result));
            };
            const onMessage = (event) => {
                const data = event.data;
                if (event.source !== target || !isPlayerOrigin(event.origin) ||
                    !data || data.source !== MSG_FROM_PLAYER || data.type !== "diagnostic" ||
                    data.requestId !== requestId || data.playbackId !== session ||
                    playbackId !== session || !samePlaybackHref(data.href, href)) {
                    return;
                }
                finish(data.diagnostics);
            };
            window.addEventListener("message", onMessage);
            timer = setTimeout(() => finish({error: "player-diagnostic-timeout"}), 3000);
            target.postMessage({
                source: MSG_FROM_PARENT, type: "diagnose",
                requestId: requestId, playbackId: session
            }, "*");
        });
    }

    window.__vipJx = {
        diagnose: diagnose,
        diagnosePlayer: diagnosePlayer,
        restore: restoreOfficial,
        rescan: silenceOfficialMedia,
        getSettings: function () {
            return {
                autoParse: settings.autoParse,
                autoPlay: settings.autoPlay,
                autoHide: settings.autoHide,
                autoHideDelay: settings.autoHideDelay,
                keepFullscreen: settings.keepFullscreen,
                autoSkipAds: settings.autoSkipAds
            };
        },
        setSettings: function (patch) {
            if (!patch) {
                return;
            }
            const autoPlayChanged = typeof patch.autoPlay === "boolean" && patch.autoPlay !== settings.autoPlay;
            const autoHideChanged = typeof patch.autoHide === "boolean" && patch.autoHide !== settings.autoHide;
            if (typeof patch.autoParse === "boolean") {
                settings.autoParse = patch.autoParse;
            }
            if (typeof patch.autoPlay === "boolean") {
                settings.autoPlay = patch.autoPlay;
            }
            if (typeof patch.autoHide === "boolean") {
                settings.autoHide = patch.autoHide;
            }
            if (patch.autoHideDelay !== undefined) {
                settings.autoHideDelay = clampDelay(patch.autoHideDelay);
            }
            if (typeof patch.keepFullscreen === "boolean") {
                settings.keepFullscreen = patch.keepFullscreen;
            }
            if (typeof patch.autoSkipAds === "boolean") {
                settings.autoSkipAds = patch.autoSkipAds;
            }
            saveSettings();
            pushConfigToPlayer();
            if (controlsApi) {
                controlsApi.renderSettings();
                if (autoHideChanged) {
                    controlsApi.applyAutoHide();
                }
            }
            if (autoPlayChanged) {
                reapplyParseUrl();
            }
            return {
                autoParse: settings.autoParse,
                autoPlay: settings.autoPlay,
                autoHide: settings.autoHide,
                autoHideDelay: settings.autoHideDelay,
                keepFullscreen: settings.keepFullscreen,
                autoSkipAds: settings.autoSkipAds
            };
        },
        getSegments: function () {
            return {seriesKey: seriesKeyOf(window.location.href),
                segments: currentSegments(), playerConnected: playerAlive};
        },
        addSegment: addSegment,
        removeSegment: removeSegment,
        markSegment: requestSegmentMark,
        stepSegment: stepSegmentTime,
        getProgress: loadProgressStore
    };

    // -----------------------------------------------------------------------
    // 设置（按站点存在 localStorage）
    // -----------------------------------------------------------------------

    function clampDelay(value) {
        const num = parseInt(value, 10);
        return isFinite(num) ? Math.min(AUTO_HIDE_DELAY_MAX, Math.max(AUTO_HIDE_DELAY_MIN, num)) : DEFAULT_AUTO_HIDE_DELAY;
    }

    function loadSettings() {
        const result = {
            autoParse: DEFAULT_AUTO_PARSE,
            autoPlay: DEFAULT_AUTO_PLAY,
            autoHide: DEFAULT_AUTO_HIDE,
            autoHideDelay: DEFAULT_AUTO_HIDE_DELAY,
            keepFullscreen: DEFAULT_KEEP_FULLSCREEN,
            autoSkipAds: DEFAULT_AUTO_SKIP_ADS
        };
        try {
            const raw = window.localStorage.getItem(SETTINGS_KEY);
            if (raw) {
                const saved = JSON.parse(raw);
                if (saved && typeof saved === "object") {
                    if (typeof saved.autoParse === "boolean") result.autoParse = saved.autoParse;
                    if (typeof saved.autoPlay === "boolean") result.autoPlay = saved.autoPlay;
                    if (typeof saved.autoHide === "boolean") result.autoHide = saved.autoHide;
                    if (saved.autoHideDelay !== undefined) result.autoHideDelay = clampDelay(saved.autoHideDelay);
                    if (typeof saved.keepFullscreen === "boolean") result.keepFullscreen = saved.keepFullscreen;
                    if (typeof saved.autoSkipAds === "boolean") result.autoSkipAds = saved.autoSkipAds;
                }
            }
        } catch (e) {}
        return result;
    }

    function saveSettings() {
        try {
            window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({
                autoParse: settings.autoParse,
                autoPlay: settings.autoPlay,
                autoHide: settings.autoHide,
                autoHideDelay: settings.autoHideDelay,
                keepFullscreen: settings.keepFullscreen,
                autoSkipAds: settings.autoSkipAds
            }));
        } catch (e) {}
    }

    // -----------------------------------------------------------------------
    // 跳过片段与播放进度：父页面是站点存储的唯一写入方。
    // -----------------------------------------------------------------------

    // 把 URL 归一成"剧集"键：同一部剧的不同集要落在一起，否则"下一集自动跳"无从谈起。
    function seriesKeyOf(href) {
        try {
            const url = new URL(href);
            const host = url.hostname;
            const path = url.pathname;
            // 腾讯视频 /x/cover/<cid>/<vid>.html —— cid 就是剧集 id
            let m = path.match(/^\/x\/cover\/([^/]+)/);
            if (m) {
                return host + "/cover/" + m[1];
            }
            // ep 是单集 ID；页面发布的季级 sitemap 才能让同季各集共用。
            m = path.match(/^\/bangumi\/play\/(ep|ss)(\d+)/);
            if (m) {
                let seasonId = m[1] === "ss" ? m[2] : "";
                if (!seasonId) {
                    const sitemap = document.querySelector('link[rel="sitemap"]');
                    const season = sitemap && sitemap.href.match(/\/season\/ss(\d+)\.xml(?:$|\?)/);
                    if (season) seasonId = season[1];
                }
                return host + "/bangumi/" + (seasonId ? "ss" + seasonId : "ep" + m[2]);
            }
            // 爱奇艺视频 ID 与专辑 ID 不同，分别读取播放页和专辑页的公开数据。
            m = path.match(/^\/(v|a)_([a-z0-9]+)/i);
            if (m) {
                const info = m[1].toLowerCase() === "v"
                    ? window.QiyiPlayerProphetData && window.QiyiPlayerProphetData.videoInfo
                    : window.Q && window.Q.PageInfo && window.Q.PageInfo.playPageInfo;
                const albumId = info && info.albumId;
                if (albumId && /^\d+$/.test(String(albumId))) return host + "/album/" + albumId;
                return host + "/" + m[1] + "_" + m[2];
            }
            // 兜底：去掉最后一段（通常是集数），保留目录
            const parts = path.split("/").filter(Boolean);
            if (parts.length > 1) {
                parts.pop();
            }
            return host + "/" + parts.join("/");
        } catch (e) {
            return String(href).slice(0, 120);
        }
    }

    function adoptSeriesSegments(store) {
        const url = new URL(window.location.href);
        const match = url.pathname.match(/^\/bangumi\/play\/(?:ep|ss)(\d+)/) ||
            url.pathname.match(/^\/((?:v|a)_[a-z0-9]+)/i);
        if (!match) return false;
        const oldKeys = url.pathname.indexOf("/bangumi/") === 0
            ? [url.hostname + "/bangumi/ep" + match[1], url.hostname + "/bangumi/" + match[1]]
            : [url.hostname + "/" + match[1]];
        const key = seriesKeyOf(url.href);
        const oldKey = oldKeys.find((candidate) => candidate !== key && Array.isArray(store[candidate]));
        if (!oldKey || Object.prototype.hasOwnProperty.call(store, key)) return false;
        store[key] = store[oldKey];
        delete store[oldKey];
        return true;
    }

    function loadSegmentStore() {
        try {
            const raw = window.localStorage.getItem(SEGMENTS_STORE_KEY);
            if (raw !== null) {
                const parsed = JSON.parse(raw);
                const store = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
                if (adoptSeriesSegments(store)) {
                    window.localStorage.setItem(SEGMENTS_STORE_KEY, JSON.stringify(store));
                }
                return store;
            }
            const legacy = JSON.parse(window.localStorage.getItem(LEGACY_SKIP_STORE_KEY) || "{}");
            const oldSettings = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) || "{}");
            const migrated = playbackRules.migrateSegments(legacy || {}, oldSettings || {});
            adoptSeriesSegments(migrated);
            window.localStorage.setItem(SEGMENTS_STORE_KEY, JSON.stringify(migrated));
            return migrated;
        } catch (e) {
            return {};
        }
    }

    function currentSegments() {
        const segments = loadSegmentStore()[seriesKeyOf(window.location.href)];
        return Array.isArray(segments) ? segments : [];
    }

    function saveSegments(segments) {
        const store = loadSegmentStore();
        store[seriesKeyOf(window.location.href)] = segments;
        try {
            window.localStorage.setItem(SEGMENTS_STORE_KEY, JSON.stringify(store));
        } catch (e) {
            showToast("片段保存失败，请检查站点存储权限");
            return false;
        }
        pushConfigToPlayer();
        if (controlsApi) controlsApi.renderSettings();
        return true;
    }

    function addSegment() {
        const segment = {id: createPlaybackId(), start: 0, end: -1, marked: false};
        return saveSegments(currentSegments().concat(segment)) ? segment : null;
    }

    function removeSegment(id) {
        return saveSegments(currentSegments().filter((segment) => segment.id !== id));
    }

    function updateSegmentMark(id, which, time) {
        if ((which !== "start" && which !== "end") || !Number.isFinite(time) || time < 0) return;
        const segments = currentSegments();
        const segment = segments.find((item) => item.id === id);
        if (!segment) return;
        segment[which] = Math.round(time * 10) / 10;
        segment.marked = true;
        saveSegments(segments);
    }

    function progressKeyOf(href) {
        const url = new URL(href);
        return url.origin + url.pathname + url.search;
    }

    function loadProgressStore() {
        try {
            const records = JSON.parse(window.localStorage.getItem(PROGRESS_STORE_KEY) || "[]");
            return Array.isArray(records) ? records.filter((item) => item &&
                typeof item.key === "string" && Number.isFinite(item.time) && item.time >= 0).slice(-PROGRESS_LIMIT) : [];
        } catch (e) {
            return [];
        }
    }

    function saveProgressStore(records) {
        try {
            window.localStorage.setItem(PROGRESS_STORE_KEY, JSON.stringify(records));
        } catch (e) {
            showToast("播放进度保存失败，请检查站点存储权限");
        }
    }

    function recordProgress(href, time, duration) {
        if (!Number.isFinite(time) || time < 0 || !Number.isFinite(duration) ||
            duration <= 0 || time > duration) return false;
        saveProgressStore(playbackRules.rememberProgress(loadProgressStore(), progressKeyOf(href), time));
        return true;
    }

    function clearEpisodeProgress(href) {
        const key = progressKeyOf(href);
        saveProgressStore(loadProgressStore().filter((item) => item.key !== key));
    }

    // 解析器在 aibox 模式下是两层 iframe，父页面 postMessage 到不了孙子，
    // 所以优先用握手时记下的 event.source，其次才是自己 iframe 的 contentWindow。
    function postToPlayer(message) {
        const targets = [];
        if (playerSource) {
            targets.push(playerSource);
        }
        if (iframe && iframe.contentWindow && targets.indexOf(iframe.contentWindow) === -1) {
            targets.push(iframe.contentWindow);
        }
        targets.forEach((target) => {
            try {
                target.postMessage(message, "*");
            } catch (e) {
            }
        });
    }

    // 进度只在新播放会话恢复；反复打开设置不会把视频拉回旧位置。
    function pushConfigToPlayer() {
        const saved = playingHref && loadProgressStore().find((item) => item.key === progressKeyOf(playingHref));
        postToPlayer({
            source: MSG_FROM_PARENT,
            type: "config",
            playbackId: playbackId,
            segments: currentSegments().filter(playbackRules.isActiveSegment),
            editingSegments: settingsOpen,
            resumeTime: saved ? saved.time : 0,
            keepFullscreen: settings.keepFullscreen,
            outerFullscreen: isWrapperFullscreen(),
            autoSkipAds: settings.autoSkipAds !== false
        });
    }

    function requestSegmentMark(id, which) {
        if (which !== "start" && which !== "end") return;
        if (!playerAlive) {
            showToast("播放器还没连上，请稍后标记");
            return;
        }
        postToPlayer({source: MSG_FROM_PARENT, type: "request-segment-mark",
            playbackId: playbackId, id: id, which: which});
    }

    function stepSegmentTime(id, which, delta) {
        if ((which !== "start" && which !== "end") || !Number.isFinite(delta)) return;
        const segments = currentSegments();
        const segment = segments.find((item) => item.id === id);
        if (!segment) return;
        let baseTime = segment[which];
        if (baseTime === -1) {
            baseTime = playerDuration > 0 ? playerDuration : (which === "end" ? segment.start : 0);
        }
        const nextTime = Math.max(0, Math.round((baseTime + delta) * 10) / 10);
        segment[which] = nextTime;
        segment.marked = true;
        saveSegments(segments);
        if (playerAlive) {
            postToPlayer({
                source: MSG_FROM_PARENT,
                type: "seek",
                playbackId: playbackId,
                time: nextTime
            });
        }
    }

    function showToast(text) {
        const node = document.createElement("div");
        node.textContent = text;
        node.style.cssText = "position:fixed;left:50%;top:14%;transform:translateX(-50%);" +
            "z-index:2147483647;padding:9px 18px;border-radius:22px;" +
            "background:rgba(18,20,29,0.88);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);" +
            "border:1px solid rgba(255,255,255,0.15);color:#fff;" +
            "font:600 13px/1.4 -apple-system,BlinkMacSystemFont,\"PingFang SC\",\"Microsoft YaHei\",sans-serif;" +
            "pointer-events:none;box-shadow:0 12px 32px rgba(0,0,0,0.45),0 2px 8px rgba(0,0,0,0.2);letter-spacing:0.3px;";
        document.body.appendChild(node);
        setTimeout(() => {
            if (node.parentNode) {
                node.parentNode.removeChild(node);
            }
        }, 1800);
    }

    // 判断消息是不是自家播放器端发来的。同时兼容新版 aibox.eu.org 与旧版 *.1ljx.com。
    function isPlayerOrigin(origin) {
        if (!origin) {
            return false;
        }
        try {
            const host = new URL(origin).hostname;
            return host === PLAYER_HOST_SUFFIX || host.endsWith("." + PLAYER_HOST_SUFFIX) ||
                host === "aibox.eu.org" || host.endsWith(".aibox.eu.org");
        } catch (e) {
            return false;
        }
    }

    function samePlaybackHref(left, right) {
        try {
            const a = new URL(left);
            const b = new URL(right);
            return a.origin === b.origin && a.pathname === b.pathname && a.search === b.search;
        } catch (e) {
            return false;
        }
    }

    // 只使用腾讯页面的正式选集列表，不点播放器的“下一个”或推荐卡片。
    // 多个列表/隐藏分页可能并存，必须按当前 cid、vid 和集号定位。
    function findNextTencentEpisode() {
        const match = window.location.pathname.match(/^\/x\/cover\/([^/]+)\/([^/.]+)\.html$/);
        if (!match) {
            return {error: "当前页面暂不支持自动下一集"};
        }
        const prefix = "video-pc_web_episode_list_" + match[1] + "_";
        const rows = Array.from(document.querySelectorAll('.episode-item[id^="video-pc_web_episode_list_"]'));
        const current = rows.find((node) => node.id.indexOf(prefix + match[2] + "_") === 0);
        const list = current && current.closest(".episode-list");
        const numberOf = (node) => {
            const text = node && node.querySelector(".episode-item-text");
            return text && /^\d+$/.test(text.textContent.trim()) ? Number(text.textContent.trim()) : 0;
        };
        const number = numberOf(current);
        if (!list || !number) {
            return {error: "未找到当前集的正式选集列表，请手动选集"};
        }
        const candidates = rows.filter((node) => node.closest(".episode-list") === list &&
            node.id.indexOf(prefix) === 0 && numberOf(node) === number + 1);
        // 腾讯会先放限免/预告，再放 VIP 正片；DOM 索引也不是实际集号。
        // 不能见到第一个预告就停止，必须检查同集号的所有候选。
        const next = candidates.find((node) => !/预告|花絮|未上线|敬请期待/.test(node.textContent));
        if (!next) {
            return {error: candidates.length
                ? "下一集只有预告或尚未上线，已停止自动续播"
                : "没有可识别的下一集，已停止自动续播"};
        }
        return {node: next, number: number + 1};
    }

    function selectPlayerEpisode(href) {
        // 选集只允许跳到当前腾讯剧集，不能接受解析器任意跨站跳转。
        const current = window.location.pathname.match(/^\/x\/cover\/([^/]+)\/([^/.]+)\.html$/);
        let target;
        try { target = new URL(href); } catch (e) { return; }
        const match = target.pathname.match(/^\/x\/cover\/([^/]+)\/([^/.]+)\.html$/);
        if (!current || !match || match[1] !== current[1] || target.origin !== window.location.origin) return;
        const prefix = "video-pc_web_episode_list_" + current[1] + "_" + match[2] + "_";
        const node = Array.from(document.querySelectorAll('.episode-item[id^="video-pc_web_episode_list_"]'))
            .find((item) => item.id.indexOf(prefix) === 0);
        if (node) {
            if (match[2] !== current[2]) node.click();
        } else {
            // 正片可能位于未加载的分页，使用已经校验过 cid 的站点 URL。
            target.search = window.location.search;
            window.location.assign(target.href);
        }
    }

    function advanceEpisode() {
        if (!engaged || !iframe || completedPlaybackId === playbackId) {
            return;
        }
        completedPlaybackId = playbackId;
        if (!settings.autoPlay) return;
        const next = window.location.hostname === "v.qq.com"
            ? findNextTencentEpisode()
            : {error: "本站暂不支持自动下一集，请手动选集"};
        if (!next.node) {
            showToast(next.error);
            return;
        }
        const previousId = playbackId;
        const previousHref = playingHref;
        showToast("正在播放第 " + next.number + " 集");
        next.node.click();
        nextEpisodeTimer = setTimeout(() => {
            if (engaged && playbackId === previousId && samePlaybackHref(window.location.href, previousHref)) {
                showToast("下一集切换未成功，请手动选集");
            }
        }, 12000);
    }

    function bindPlayerMessages() {
        window.addEventListener("message", (event) => {
            let data = event.data;
            if (typeof data === "string") {
                try {
                    data = JSON.parse(data);
                } catch (e) {
                    return;
                }
            }
            if (!data || data.source !== MSG_FROM_PLAYER) {
                return;
            }
            if (!isPlayerOrigin(event.origin) || !engaged || !iframe || !event.source) {
                return;
            }
            // 直连模式必须来自本 iframe；aibox 的孙 iframe 仍按来源域名与目标剧集校验。
            if (isPlayerOrigin(new URL(iframe.src).origin) && event.source !== iframe.contentWindow) {
                return;
            }
            // iframe 导航后的 pagehide 补报仍属于上一集，只允许它写自己的进度。
            if (data.type === "progress" && previousPlayback &&
                event.source === previousPlayback.source &&
                data.playbackId === previousPlayback.playbackId &&
                samePlaybackHref(data.href, previousPlayback.href) && !previousPlayback.completed) {
                if (!progressUpdatedForPlayback || progressKeyOf(data.href) !== progressKeyOf(playingHref)) {
                    recordProgress(data.href, data.time, data.duration);
                }
                return;
            }
            const handshake = data.type === "hello" || data.type === "ready";
            if (!samePlaybackHref(data.href, playingHref) ||
                !samePlaybackHref(window.location.href, playingHref)) {
                return;
            }
            if (!handshake && (event.source !== playerSource || data.playbackId !== playbackId)) {
                return;
            }
            if (data.type === "ended") {
                progressUpdatedForPlayback = true;
                clearEpisodeProgress(data.href);
                advanceEpisode();
                return;
            }
            playerSource = event.source;
            playerAlive = true;
            if (data.type === "hello" || data.type === "ready") {
                if (Number.isFinite(data.duration) && data.duration > 0) {
                    playerDuration = data.duration;
                }
                pushConfigToPlayer();
                if (controlsApi) {
                    controlsApi.renderSettings();
                }
                return;
            }
            if (data.type === "select-episode") {
                selectPlayerEpisode(data.targetHref);
                return;
            }
            if (data.type === "segment-mark") {
                updateSegmentMark(data.id, data.which, data.time);
                return;
            }
            if (data.type === "progress") {
                if (Number.isFinite(data.duration) && data.duration > 0) {
                    playerDuration = data.duration;
                }
                if (completedPlaybackId !== playbackId && recordProgress(data.href, data.time, data.duration)) {
                    progressUpdatedForPlayback = true;
                }
                return;
            }
            if (data.type === "restarted") {
                completedPlaybackId = "";
                progressUpdatedForPlayback = true;
                return;
            }
            if (data.type === "toggle-fullscreen" && (settings.keepFullscreen || isWrapperFullscreen())) {
                togglePlayerFullscreen();
                return;
            }
            if (data.type === "toast") {
                showToast(String(data.text || "").slice(0, 80));
            }
        }, false);
    }

    function formatSeconds(value) {
        const total = Math.max(0, Math.round(Number(value) || 0));
        const m = Math.floor(total / 60);
        const s = total % 60;
        return m + ":" + (s < 10 ? "0" : "") + s;
    }

    // 自动播放开关只影响加载时的地址，所以切换后重载一次让它立刻生效
    function reapplyParseUrl() {
        if (!wrapper || !iframe) {
            return;
        }
        loadParser(window.location.href);
    }

    // -----------------------------------------------------------------------
    // 按钮
    // -----------------------------------------------------------------------

    function createControls(playerNode) {
        const style = document.createElement("style");
        style.textContent = `
            #vip_jx_box {position:fixed; top:120px; left:8px; z-index:2147483647; display:flex; flex-direction:column; align-items:flex-start; gap:8px; padding:6px; border-radius:18px; background:rgba(18,20,30,.78); backdrop-filter:blur(16px); -webkit-backdrop-filter:blur(16px); border:1px solid rgba(255,255,255,.12); box-shadow:0 8px 24px rgba(0,0,0,.35), 0 2px 8px rgba(0,0,0,.2); transition:transform .28s cubic-bezier(.2,.8,.2,1);}
            #vip_jx_box.vip_jx_hidden {transform:translateX(calc(-100% - 16px)); pointer-events:none;}
            #vip_jx_box > button {width:40px; height:40px; padding:0; border:1px solid rgba(255,255,255,.14); border-radius:12px; color:#fff; font:600 13px/1 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif; cursor:pointer; display:flex; align-items:center; justify-content:center; box-shadow:0 4px 12px rgba(0,0,0,.2); transition:all .2s cubic-bezier(.2,.8,.2,1);}
            #vip_start {background:linear-gradient(135deg,#7c3aed 0%,#6366f1 100%); box-shadow:0 4px 14px rgba(124,58,237,.38);}
            #vip_start:hover:not(:disabled) {transform:translateY(-1px) scale(1.03); box-shadow:0 6px 18px rgba(124,58,237,.52); filter:brightness(1.08);}
            #vip_reload {background:linear-gradient(135deg,#e11d48 0%,#f43f5e 100%); box-shadow:0 4px 14px rgba(225,29,72,.32);}
            #vip_reload:hover:not(:disabled) {transform:translateY(-1px) scale(1.03); box-shadow:0 6px 18px rgba(225,29,72,.48); filter:brightness(1.08);}
            #vip_settings {background:linear-gradient(135deg,#0d9488 0%,#059669 100%); box-shadow:0 4px 14px rgba(13,148,136,.32);}
            #vip_settings:hover:not(:disabled) {transform:translateY(-1px) scale(1.03); box-shadow:0 6px 18px rgba(13,148,136,.48); filter:brightness(1.08);}
            #vip_jx_box > button:active:not(:disabled) {transform:scale(0.95);}
            #vip_jx_box > button:disabled {cursor:wait; opacity:.65; filter:grayscale(.2); transform:none!important; box-shadow:none!important;}
            #vip_jx_handle {position:fixed; left:0; top:120px; z-index:2147483646; width:20px; height:62px; border-radius:0 12px 12px 0; background:linear-gradient(180deg,#7c3aed 0%,#4f46e5 100%); border:1px solid rgba(255,255,255,.18); border-left:none; color:#fff; font:700 11px/1 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif; letter-spacing:2px; writing-mode:vertical-rl; display:flex; align-items:center; justify-content:center; cursor:pointer; user-select:none; box-shadow:3px 0 16px rgba(124,58,237,.35), 1px 0 6px rgba(0,0,0,.25); opacity:0; transform:translateX(-100%); transition:opacity .22s ease, transform .24s cubic-bezier(.2,.8,.2,1), width .15s ease; pointer-events:none;}
            #vip_jx_handle.vip_jx_show {opacity:1; transform:translateX(0); pointer-events:auto;}
            #vip_jx_handle:hover {width:24px; filter:brightness(1.12);}
            #vip_jx_panel {display:none; position:absolute; left:60px; top:0; box-sizing:border-box; width:min(340px,calc(100vw - 78px)); max-height:calc(100dvh - 136px); overflow-y:auto; overscroll-behavior:contain; color-scheme:dark; scrollbar-width:thin; scrollbar-color:rgba(255,255,255,.2) transparent; padding:15px 16px 14px; border-radius:16px; background:rgba(20,23,34,.94); backdrop-filter:blur(24px); -webkit-backdrop-filter:blur(24px); border:1px solid rgba(255,255,255,.12); color:#f8fafc; font:400 13px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif; box-shadow:0 20px 48px rgba(0,0,0,.5), 0 0 1px 1px rgba(255,255,255,.08);}
            #vip_jx_panel::-webkit-scrollbar {width:5px;}
            #vip_jx_panel::-webkit-scrollbar-thumb {background:rgba(255,255,255,.2); border-radius:4px;}
            #vip_jx_panel::-webkit-scrollbar-thumb:hover {background:rgba(255,255,255,.35);}
            #vip_jx_panel.vip_jx_open {display:block;}
            #vip_jx_panel .vip_jx_head {display:flex; align-items:center; justify-content:space-between; margin-bottom:8px; font-size:13.5px; font-weight:700; color:#f1f5f9; letter-spacing:.2px;}
            #vip_jx_panel > .vip_jx_head:first-child {position:sticky; top:0; z-index:2; padding:4px 0; background:rgba(20,23,34,.98);}
            @media (pointer:coarse) {#vip_jx_panel .vip_jx_head .vip_jx_close {min-width:44px; min-height:44px; width:44px; height:44px;} #vip_jx_box > button {min-width:44px; min-height:44px;}}
            #vip_jx_panel .vip_jx_close {cursor:pointer; width:30px; height:30px; min-width:30px; min-height:30px; border:1px solid rgba(255,255,255,.08); border-radius:8px; background:rgba(255,255,255,.06); color:rgba(255,255,255,.7); font:inherit; font-size:16px; line-height:1; display:flex; align-items:center; justify-content:center; transition:all .16s ease;}
            #vip_jx_panel .vip_jx_close:hover {background:rgba(255,255,255,.15); color:#fff; border-color:rgba(255,255,255,.2); transform:scale(1.05);}
            #vip_jx_panel .vip_jx_row {display:flex; align-items:center; justify-content:space-between; gap:8px; min-height:40px; padding:3px 6px; border-radius:8px; cursor:pointer; user-select:none; color:#e2e8f0; font-size:12.5px; transition:background .15s ease;}
            #vip_jx_panel .vip_jx_row:hover {background:rgba(255,255,255,.04);}
            #vip_jx_panel .vip_jx_row input[type=checkbox] {position:absolute; opacity:0; width:0; height:0;}
            #vip_jx_panel .vip_jx_row i {flex:none; width:36px; height:20px; border-radius:10px; background:rgba(255,255,255,.16); border:1px solid rgba(255,255,255,.08); position:relative; transition:all .2s cubic-bezier(.2,.8,.2,1);}
            #vip_jx_panel .vip_jx_row i::after {content:""; position:absolute; top:2px; left:2px; width:14px; height:14px; border-radius:50%; background:#fff; box-shadow:0 1px 4px rgba(0,0,0,.3); transition:transform .2s cubic-bezier(.2,.8,.2,1);}
            #vip_jx_panel .vip_jx_row input:checked + i {background:linear-gradient(135deg,#8b5cf6,#6366f1); border-color:transparent; box-shadow:0 2px 8px rgba(124,58,237,.35);}
            #vip_jx_panel .vip_jx_row input:checked + i::after {transform:translateX(16px);}
            #vip_jx_panel .vip_jx_row:focus-within {outline:2px solid #a78bfa; outline-offset:2px; border-radius:6px;}
            #vip_jx_panel .vip_jx_numwrap {display:flex; align-items:center; gap:5px; color:rgba(255,255,255,.65); font-size:11.5px;}
            #vip_jx_panel .vip_jx_num {width:48px; height:26px; padding:0 4px; border:1px solid rgba(255,255,255,.16); border-radius:6px; background:rgba(255,255,255,.07); color:#fff; font-size:12px; font-family:inherit; text-align:center; transition:border-color .15s, box-shadow .15s;}
            #vip_jx_panel .vip_jx_num:focus {outline:none; border-color:#8b5cf6; box-shadow:0 0 0 2px rgba(139,92,246,.25); background:rgba(255,255,255,.1);}
            #vip_jx_panel .vip_jx_num:disabled {opacity:.35;}
            #vip_jx_panel .vip_jx_tip {margin-top:10px; padding:9px 11px; border-radius:8px; background:rgba(255,255,255,.03); border:1px solid rgba(255,255,255,.06); color:#94a3b8; font-size:11px; line-height:1.55;}
            #vip_jx_panel .vip_jx_reset {display:inline-flex; align-items:center; min-height:36px; margin-top:6px; padding:0; border:0; background:none; cursor:pointer; color:#a78bfa; font:inherit; font-size:11.5px; font-weight:500; transition:color .15s;}
            #vip_jx_panel .vip_jx_reset:hover {color:#c4b5fd; text-decoration:underline; text-underline-offset:3px;}
            #vip_jx_panel .vip_jx_sep {margin:10px 0 8px; border-top:1px solid rgba(255,255,255,.08);}
            #vip_jx_panel .vip_jx_segment {padding:10px; margin-bottom:8px; border-radius:10px; background:rgba(255,255,255,.035); border:1px solid rgba(255,255,255,.07); transition:border-color .15s ease;}
            #vip_jx_panel .vip_jx_segment:hover {border-color:rgba(255,255,255,.14);}
            #vip_jx_panel .vip_jx_segment_state {display:block; margin-bottom:7px; color:#94a3b8; font-size:11px; line-height:1.45; overflow-wrap:anywhere;}
            #vip_jx_panel .vip_jx_segment_actions {display:grid; grid-template-columns:repeat(2,minmax(0,1fr)) auto; gap:6px;}
            #vip_jx_panel .vip_jx_time_col {display:flex; align-items:stretch; min-height:42px; border:1px solid rgba(255,255,255,.1); border-radius:8px; background:rgba(255,255,255,.06); overflow:hidden; transition:border-color .15s ease, background .15s ease;}
            #vip_jx_panel .vip_jx_time_col:hover {border-color:rgba(255,255,255,.2); background:rgba(255,255,255,.09);}
            #vip_jx_panel .vip_jx_time_col .vip_jx_mark_btn {flex:1; min-width:0; padding:4px 6px; border:none; background:transparent; color:#e2e8f0; font:inherit; font-size:12px; font-weight:500; cursor:pointer; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:2px; transition:background .15s;}
            #vip_jx_panel .vip_jx_time_col .vip_jx_mark_btn:hover:not(:disabled) {background:rgba(255,255,255,.08);}
            #vip_jx_panel .vip_jx_time_col .vip_jx_mark_btn span {font-size:11px; color:#a5b4fc; font-weight:600;}
            #vip_jx_panel .vip_jx_time_col .vip_jx_mark_btn:disabled {opacity:.4; cursor:not-allowed;}
            #vip_jx_panel .vip_jx_stepper {display:flex; flex-direction:column; width:26px; border-left:1px solid rgba(255,255,255,.08); background:rgba(0,0,0,.15);}
            #vip_jx_panel .vip_jx_step {flex:1; padding:0; border:none; background:transparent; color:rgba(255,255,255,.75); font:bold 12px/1 -apple-system,BlinkMacSystemFont,sans-serif; cursor:pointer; display:flex; align-items:center; justify-content:center; transition:background .12s, color .12s; user-select:none;}
            #vip_jx_panel .vip_jx_step:first-child {border-bottom:1px solid rgba(255,255,255,.08);}
            #vip_jx_panel .vip_jx_step:hover:not(:disabled) {background:rgba(124,58,237,.35); color:#fff;}
            #vip_jx_panel .vip_jx_step:active:not(:disabled) {background:rgba(124,58,237,.55);}
            #vip_jx_panel .vip_jx_step:disabled {opacity:.3; cursor:not-allowed;}
            #vip_jx_panel .vip_jx_delete_btn {min-height:42px; min-width:44px; padding:6px; border:1px solid rgba(255,255,255,.1); border-radius:8px; background:rgba(255,255,255,.06); color:#f87171; font:inherit; font-size:12px; font-weight:500; cursor:pointer; transition:all .15s;}
            #vip_jx_panel .vip_jx_delete_btn:hover:not(:disabled) {background:rgba(239,68,68,.18); border-color:rgba(239,68,68,.35); color:#fca5a5;}
            #vip_jx_panel .vip_jx_delete_btn:active:not(:disabled) {transform:scale(0.97);}
            #vip_jx_panel button:focus-visible {outline:2px solid #a78bfa; outline-offset:2px;}
            #vip_jx_add_segment {width:100%; height:38px; margin-top:10px; border:none; border-radius:10px; background:linear-gradient(135deg,#7c3aed 0%,#6366f1 100%); color:#fff; font-weight:600; font-size:13px; box-shadow:0 4px 14px rgba(124,58,237,.35);}
            #vip_jx_add_segment:hover {box-shadow:0 6px 20px rgba(124,58,237,.5); filter:brightness(1.08);}
            #vip_jx_panel .vip_jx_empty {color:rgba(255,255,255,.55); padding:14px 0; text-align:center; font-size:12px;}
            .vip_jx_iframe_wrapper:fullscreen {position:fixed!important; inset:0!important; width:100vw!important; height:100dvh!important;}
            @media (prefers-reduced-motion:reduce) {#vip_jx_box,#vip_jx_box *,#vip_jx_box *::before,#vip_jx_box *::after,#vip_jx_handle {transition:none!important;animation:none!important;} #vip_jx_box button {transform:none!important;}}
        `;
        document.documentElement.appendChild(style);

        const box = document.createElement("div");
        box.id = "vip_jx_box";

        const startButton = document.createElement("button");
        startButton.id = "vip_start";
        startButton.type = "button";
        startButton.textContent = "解析";
        startButton.title = "等官方播放器出来后，点这里再解析";

        const reloadButton = document.createElement("button");
        reloadButton.id = "vip_reload";
        reloadButton.type = "button";
        reloadButton.textContent = "刷";
        reloadButton.title = "重新加载当前解析";

        const settingsButton = document.createElement("button");
        settingsButton.id = "vip_settings";
        settingsButton.type = "button";
        settingsButton.textContent = "设";
        settingsButton.title = "设置：自动解析 / 自动播放";

        const panel = document.createElement("div");
        panel.id = "vip_jx_panel";
        panel.innerHTML = `
            <div class="vip_jx_head"><span>设置</span><button type="button" class="vip_jx_close" aria-label="关闭设置">×</button></div>
            <label class="vip_jx_row"><span>自动解析</span><input type="checkbox" id="vip_jx_auto_parse"><i></i></label>
            <label class="vip_jx_row"><span>自动播放</span><input type="checkbox" id="vip_jx_auto_play"><i></i></label>
            <label class="vip_jx_row"><span>自动去流内广告</span><input type="checkbox" id="vip_jx_auto_skip_ads"><i></i></label>
            <label class="vip_jx_row"><span>切集保持全屏</span><input type="checkbox" id="vip_jx_keep_fullscreen"><i></i></label>
            <label class="vip_jx_row"><span>自动缩进</span><input type="checkbox" id="vip_jx_auto_hide"><i></i></label>
            <div class="vip_jx_row"><span>完全展现</span><span class="vip_jx_numwrap"><input type="number" id="vip_jx_delay" class="vip_jx_num" min="1" max="60" step="1">秒</span></div>
            <div class="vip_jx_sep"></div>
            <div class="vip_jx_head"><span>跳过片段 · 本剧共用</span></div>
            <div id="vip_jx_segments"></div>
            <button type="button" id="vip_jx_add_segment">增加片段</button>
            <div class="vip_jx_tip"></div>
            <button type="button" class="vip_jx_reset">恢复默认</button>
        `;
        const autoParseInput = panel.querySelector("#vip_jx_auto_parse");
        const autoPlayInput = panel.querySelector("#vip_jx_auto_play");
        const autoSkipAdsInput = panel.querySelector("#vip_jx_auto_skip_ads");
        const keepFullscreenInput = panel.querySelector("#vip_jx_keep_fullscreen");
        const autoHideInput = panel.querySelector("#vip_jx_auto_hide");
        const delayInput = panel.querySelector("#vip_jx_delay");
        const segmentList = panel.querySelector("#vip_jx_segments");
        const tipNode = panel.querySelector(".vip_jx_tip");

        const handle = document.createElement("div");
        handle.id = "vip_jx_handle";
        handle.textContent = "解析";
        handle.title = "点击展开";

        let expanded = true;
        let collapseTimer = null;

        function renderSettings() {
            autoParseInput.checked = settings.autoParse;
            autoPlayInput.checked = settings.autoPlay;
            autoSkipAdsInput.checked = settings.autoSkipAds;
            keepFullscreenInput.checked = settings.keepFullscreen;
            autoHideInput.checked = settings.autoHide;
            delayInput.value = String(settings.autoHideDelay);
            delayInput.disabled = !settings.autoHide;

            segmentList.replaceChildren();
            const segments = currentSegments();
            if (!segments.length) {
                const empty = document.createElement("div");
                empty.className = "vip_jx_empty";
                empty.textContent = "还没有片段，点击下方按钮添加";
                segmentList.appendChild(empty);
            }
            segments.forEach((segment, index) => {
                const row = document.createElement("div");
                row.className = "vip_jx_segment";
                const status = document.createElement("span");
                status.className = "vip_jx_segment_state";
                status.textContent = "片段 " + (index + 1) + " · " +
                    (!segment.marked ? "未标记" : playbackRules.isActiveSegment(segment)
                        ? "关闭设置后自动跳过" : "区间未完成，结束需晚于开始");
                const actions = document.createElement("div");
                actions.className = "vip_jx_segment_actions";
                ["start", "end"].forEach((which) => {
                    const col = document.createElement("div");
                    col.className = "vip_jx_time_col";
                    const label = which === "start" ? "开始" : "结束";

                    const button = document.createElement("button");
                    button.type = "button";
                    button.className = "vip_jx_mark_btn";
                    button.dataset.segmentId = segment.id;
                    button.dataset.action = which;
                    button.setAttribute("aria-label", label + "片段 " + (index + 1));
                    button.textContent = label;
                    button.disabled = !playerAlive;

                    const value = document.createElement("span");
                    value.textContent = segment[which] === -1 ? "到结尾" : formatSeconds(segment[which]);
                    button.appendChild(value);

                    const stepper = document.createElement("div");
                    stepper.className = "vip_jx_stepper";

                    const plus = document.createElement("button");
                    plus.type = "button";
                    plus.className = "vip_jx_step";
                    plus.dataset.segmentId = segment.id;
                    plus.dataset.action = "step";
                    plus.dataset.target = which;
                    plus.dataset.delta = "0.5";
                    plus.setAttribute("aria-label", label + "+0.5秒");
                    plus.title = "+0.5秒";
                    plus.textContent = "+";
                    plus.disabled = !playerAlive;

                    const minus = document.createElement("button");
                    minus.type = "button";
                    minus.className = "vip_jx_step";
                    minus.dataset.segmentId = segment.id;
                    minus.dataset.action = "step";
                    minus.dataset.target = which;
                    minus.dataset.delta = "-0.5";
                    minus.setAttribute("aria-label", label + "-0.5秒");
                    minus.title = "-0.5秒";
                    minus.textContent = "-";
                    minus.disabled = !playerAlive;

                    stepper.appendChild(plus);
                    stepper.appendChild(minus);
                    col.appendChild(button);
                    col.appendChild(stepper);
                    actions.appendChild(col);
                });

                const delBtn = document.createElement("button");
                delBtn.type = "button";
                delBtn.className = "vip_jx_delete_btn";
                delBtn.dataset.segmentId = segment.id;
                delBtn.dataset.action = "delete";
                delBtn.setAttribute("aria-label", "删除片段 " + (index + 1));
                delBtn.textContent = "删除";
                actions.appendChild(delBtn);
                row.appendChild(status);
                row.appendChild(actions);
                segmentList.appendChild(row);
            });
            tipNode.textContent = "开始、结束记录当前播放时间。只点结束设片头，只点开始设片尾。" +
                "打开设置时暂停跳过。进度自动记忆，本站最多 10 集。";
        }

        function setPanelOpen(open) {
            settingsOpen = open;
            panel.classList.toggle("vip_jx_open", open);
            settingsButton.setAttribute("aria-expanded", String(open));
            pushConfigToPlayer();
            if (open) {
                expand();
                renderSettings();
            }
        }

        // --- 靠边自动缩进 -------------------------------------------------

        function clearCollapse() {
            if (collapseTimer) {
                clearTimeout(collapseTimer);
                collapseTimer = null;
            }
        }

        function scheduleCollapse() {
            if (!settings.autoHide || collapseTimer) {
                return;
            }
            // 面板开着时不缩进，免得设置改一半被收走
            if (panel.classList.contains("vip_jx_open")) {
                return;
            }
            collapseTimer = setTimeout(() => {
                collapseTimer = null;
                collapse();
            }, Math.max(AUTO_HIDE_DELAY_MIN, settings.autoHideDelay) * 1000);
        }

        function collapse() {
            if (!settings.autoHide) {
                return;
            }
            expanded = false;
            if (settingsOpen) setPanelOpen(false);
            box.classList.add("vip_jx_hidden");
            handle.classList.add("vip_jx_show");
        }

        function expand() {
            expanded = true;
            clearCollapse();
            box.classList.remove("vip_jx_hidden");
            handle.classList.remove("vip_jx_show");
        }

        function applyAutoHide() {
            if (settings.autoHide) {
                // 先完整展示 autoHideDelay 秒，再缩进
                scheduleCollapse();
            } else {
                expand();
            }
        }

        // 鼠标热区判定。绝大多数位置在第一个判断就返回，不做任何布局读取。
        function onPointerMove(event) {
            if (!settings.autoHide) {
                return;
            }
            const x = event.clientX;
            const y = event.clientY;
            if (expanded && x <= HOVER_ZONE_X) {
                const rect = box.getBoundingClientRect();
                if (x >= rect.left - 8 && x <= rect.right + 8 && y >= rect.top - 8 && y <= rect.bottom + 8) {
                    clearCollapse();
                    return;
                }
            }
            if (x <= EDGE_ZONE_X) {
                const top = box.offsetTop || 120;
                if (y >= top - EDGE_ZONE_Y && y <= top + box.offsetHeight + EDGE_ZONE_Y) {
                    if (expanded) {
                        clearCollapse();
                    } else {
                        expand();
                    }
                    return;
                }
            }
            if (expanded && !collapseTimer) {
                scheduleCollapse();
            }
        }

        // --- 事件接线 -----------------------------------------------------

        startButton.addEventListener("click", () => begin(playerNode, startButton));

        reloadButton.addEventListener("click", () => {
            if (!iframe) {
                begin(playerNode, startButton);
                return;
            }
            reapplyParseUrl();
            const container = document.querySelector(playerNode.container);
            if (container) {
                mountPlayer(playerNode, container);
            }
        });

        settingsButton.addEventListener("click", () => {
            setPanelOpen(!settingsOpen);
            if (!settingsOpen) scheduleCollapse();
        });

        handle.addEventListener("click", () => {
            expand();
            scheduleCollapse();
        });

        panel.querySelector(".vip_jx_close").addEventListener("click", () => {
            setPanelOpen(false);
            scheduleCollapse();
        });

        panel.querySelector(".vip_jx_reset").addEventListener("click", () => {
            settings.autoParse = DEFAULT_AUTO_PARSE;
            settings.autoPlay = DEFAULT_AUTO_PLAY;
            settings.autoSkipAds = DEFAULT_AUTO_SKIP_ADS;
            settings.autoHide = DEFAULT_AUTO_HIDE;
            settings.autoHideDelay = DEFAULT_AUTO_HIDE_DELAY;
            settings.keepFullscreen = DEFAULT_KEEP_FULLSCREEN;
            saveSettings();
            pushConfigToPlayer();
            renderSettings();
            applyAutoHide();
        });

        autoParseInput.addEventListener("change", () => {
            settings.autoParse = autoParseInput.checked;
            saveSettings();
            // 刚打开开关时如果还没开始解析，立刻来一次，不用再手点
            if (settings.autoParse && !wrapper) {
                begin(playerNode, startButton);
            }
        });

        autoPlayInput.addEventListener("change", () => {
            settings.autoPlay = autoPlayInput.checked;
            saveSettings();
            reapplyParseUrl();
        });

        autoSkipAdsInput.addEventListener("change", () => {
            settings.autoSkipAds = autoSkipAdsInput.checked;
            saveSettings();
            pushConfigToPlayer();
            if (wrapper && iframe) {
                reapplyParseUrl();
            }
        });

        keepFullscreenInput.addEventListener("change", () => {
            settings.keepFullscreen = keepFullscreenInput.checked;
            saveSettings();
            pushConfigToPlayer();
        });

        autoHideInput.addEventListener("change", () => {
            settings.autoHide = autoHideInput.checked;
            saveSettings();
            renderSettings();
            applyAutoHide();
        });

        delayInput.addEventListener("change", () => {
            settings.autoHideDelay = clampDelay(delayInput.value);
            saveSettings();
            renderSettings();
        });

        panel.querySelector("#vip_jx_add_segment").addEventListener("click", addSegment);
        segmentList.addEventListener("click", (event) => {
            const button = event.target.closest("button[data-segment-id]");
            if (!button || !segmentList.contains(button)) return;
            const action = button.dataset.action;
            if (action === "delete") {
                removeSegment(button.dataset.segmentId);
            } else if (action === "step") {
                stepSegmentTime(button.dataset.segmentId, button.dataset.target, parseFloat(button.dataset.delta));
            } else {
                requestSegmentMark(button.dataset.segmentId, action);
            }
        });

        // 点面板外面自动收起
        document.addEventListener("click", (event) => {
            // 删除会同步重建行，旧按钮已离开 DOM；事件路径仍保留它原来的容器。
            if (!panel.classList.contains("vip_jx_open") || event.composedPath().includes(box)) {
                return;
            }
            setPanelOpen(false);
            scheduleCollapse();
        });

        document.addEventListener("mousemove", onPointerMove, {passive: true});
        box.addEventListener("mouseenter", () => {
            if (settings.autoHide) {
                clearCollapse();
            }
        });
        box.addEventListener("mouseleave", () => {
            if (settings.autoHide) {
                scheduleCollapse();
            }
        });

        box.appendChild(startButton);
        box.appendChild(reloadButton);
        box.appendChild(settingsButton);
        box.appendChild(panel);
        document.body.appendChild(box);
        document.body.appendChild(handle);
        renderSettings();
        applyAutoHide();

        controlsApi = {
            panel: panel,
            handle: handle,
            expand: expand,
            collapse: collapse,
            applyAutoHide: applyAutoHide,
            renderSettings: renderSettings,
            setPanelOpen: setPanelOpen
        };

        return {startButton: startButton, panel: panel, renderSettings: renderSettings};
    }

    return {
        start() {
            const playerNode = playerContainers.find((value) => value.host === window.location.host);
            if (!playerNode) {
                console.warn(window.location.host + " 暂不支持");
                return;
            }
            settings = loadSettings();
            loadSegmentStore();
            bindPlayerMessages();
            const boot = () => {
                const controls = createControls(playerNode);
                if (settings.autoParse) {
                    setTimeout(() => {
                        // 用户已经手点过、或正在等待，就别再插一脚了
                        if (!wrapper && !starting) {
                            begin(playerNode, controls.startButton);
                        }
                    }, AUTO_PARSE_DELAY);
                }
            };
            if (document.body) {
                boot();
            } else {
                document.addEventListener("DOMContentLoaded", boot);
            }
        }
    };
})();

// ---------------------------------------------------------------------------
// 播放器端（子）
//
// 这一段跑在解析播放器自己的页面上（@include *://*.1ljx.com/_player/*）。
// 它和 <video> 同源——所以能读 currentTime、能 seek，这正是父页面做不到的。
// 两份脚本用 postMessage 通信：
//   子 -> 父：hello / ready / segment-mark / progress / ended / select-episode / toggle-fullscreen
//   父 -> 子：config / request-segment-mark / pause
// ---------------------------------------------------------------------------
// 播放器原生选集面板：保留原条目和简介，仅调整布局及当前集定位。
const episodePicker = (function () {
    const STORE_KEY = "vip_jx_episode_v1";
    const ITEM_SELECTOR = ".home-vlist .episode-list > li";
    const CSS = `
        .llqplayer-home.vip-jx-picker {box-sizing:border-box!important; width:min(900px,calc(100% - 24px))!important; max-width:none!important; left:auto!important; right:12px!important; top:16px!important; bottom:72px!important; height:auto!important; padding:48px 14px 14px!important; overflow:auto!important; background:rgba(18,20,30,.94)!important; backdrop-filter:blur(24px)!important; -webkit-backdrop-filter:blur(24px)!important; border:1px solid rgba(255,255,255,.12)!important; border-radius:16px!important; color:#f8fafc!important; scrollbar-gutter:stable; box-shadow:0 24px 60px rgba(0,0,0,.6), 0 0 1px 1px rgba(255,255,255,.08)!important; scrollbar-width:thin; scrollbar-color:rgba(255,255,255,.2) transparent; transform:none!important; transition:none!important; animation:none!important;}
        .llqplayer-home.vip-jx-picker::-webkit-scrollbar {width:6px;}
        .llqplayer-home.vip-jx-picker::-webkit-scrollbar-thumb {background:rgba(255,255,255,.2); border-radius:4px;}
        .llqplayer-home.vip-jx-picker::-webkit-scrollbar-thumb:hover {background:rgba(255,255,255,.35);}
        .vip-jx-picker .home-content {width:100%!important; margin:0!important; padding:0!important; height:auto!important;}
        .vip-jx-picker > :not(.home-content),.vip-jx-picker .home-head, .vip-jx-picker .home-content > br,.vip-jx-picker .home-vlist-title {display:none!important;}
        .vip-jx-picker .home-x {display:flex!important; position:sticky!important; top:-40px!important; float:right; align-items:center; justify-content:center; width:38px!important; height:38px!important; margin:-44px 0 0!important; z-index:2; color:rgba(255,255,255,.85)!important; background:rgba(255,255,255,.08)!important; border:1px solid rgba(255,255,255,.12)!important; border-radius:10px!important; cursor:pointer; transition:all .18s ease!important;}
        .vip-jx-picker .home-x:hover {background:rgba(255,255,255,.18)!important; color:#fff!important; border-color:rgba(255,255,255,.25)!important; transform:scale(1.05);}
        .vip-jx-picker .home-vlist {margin:0!important; padding:0!important; width:100%!important;}
        .vip-jx-picker .home-vlist .episode-list {display:grid!important; grid-template-columns:repeat(3,minmax(0,1fr))!important; gap:10px!important; width:100%!important; margin:0!important; padding:var(--vip-jx-edge-space,0px) 0!important; list-style:none!important;}
        .vip-jx-picker .episode-list > li {box-sizing:border-box!important; display:flex!important; align-items:center!important; float:none!important; position:relative!important; min-width:0!important; width:auto!important; min-height:74px!important; height:auto!important; margin:0!important; padding:12px 14px!important; background:rgba(255,255,255,.04)!important; border:1px solid rgba(255,255,255,.08)!important; border-radius:10px!important; color:#f8fafc!important; cursor:pointer; box-shadow:none!important; text-shadow:none!important; transition:all .2s cubic-bezier(.2,.8,.2,1)!important;}
        .vip-jx-picker .episode-list > li > :not(.covered) {display:none!important;}
        .vip-jx-picker .episode-list > li > .covered {display:block!important; position:static!important; width:auto!important; height:auto!important; margin:0!important; padding:0!important; overflow:visible!important; white-space:normal!important; background:none!important; color:inherit!important; font:14px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif!important; text-align:left!important; word-break:break-word!important;}
        .vip-jx-picker .episode-list > li > .covered > * {display:none!important;}
        .vip-jx-picker .episode-list > li:hover {background:rgba(255,255,255,.09)!important; border-color:rgba(255,255,255,.2)!important; transform:translateY(-2px)!important; box-shadow:0 8px 20px rgba(0,0,0,.35)!important;}
        .vip-jx-picker .episode-list > li.vip-jx-current {background:linear-gradient(135deg,rgba(124,58,237,.32),rgba(99,102,241,.24))!important; border:1.5px solid #818cf8!important; color:#ffffff!important; font-weight:600!important; box-shadow:0 0 20px rgba(129,140,248,.35), inset 0 0 12px rgba(129,140,248,.15)!important;}
        .vip-jx-picker .episode-list > li:focus-visible, .vip-jx-picker .home-x:focus-visible {outline:2px solid #818cf8!important; outline-offset:2px;}
        @media (max-width:480px) {.llqplayer-home.vip-jx-picker {right:6px!important; width:calc(100% - 12px)!important; padding-left:8px!important; padding-right:8px!important;} .vip-jx-picker .episode-list > li {padding:8px 10px!important; min-height:64px!important;}}
        @media (prefers-reduced-motion:reduce) {.vip-jx-picker .episode-list > li {transition:none!important; transform:none!important;}}
    `;

    function itemHref(item) {
        // 仅读取地址，不执行或 eval 上游 onclick 内容。
        const match = String(item.getAttribute("onclick") || "").match(/T\.message\(\s*1\s*,\s*(['"])(https?:\/\/[^'"]+)\1\s*\)/);
        return match ? match[2] : "";
    }

    function episodeIdentity(href) {
        try {
            const url = new URL(href);
            const match = url.pathname.match(/^\/x\/cover\/([^/]+)\/([^/.]+)\.html$/);
            return match ? {series: url.origin + "/cover/" + match[1], video: match[2]} : null;
        } catch (e) {
            return null;
        }
    }

    function currentItem(items, href, remembered) {
        const identity = episodeIdentity(href);
        const exact = items.find((item) => {
            const candidate = episodeIdentity(itemHref(item));
            return identity && candidate && candidate.series === identity.series && candidate.video === identity.video;
        });
        // 页面指定的集优先于上游 active 和旧记录，绝不因记忆跳回上一集。
        if (exact) return exact;
        if (identity) return null;
        return items.find((item) => item.classList.contains("active")) || items.find((item) => itemHref(item) === remembered) || null;
    }

    function centeredScrollTop(panel, item) {
        const p = panel.getBoundingClientRect();
        const i = item.getBoundingClientRect();
        return Math.max(0, Math.min(panel.scrollHeight - panel.clientHeight,
            panel.scrollTop + i.top - p.top + i.height / 2 - panel.clientHeight / 2));
    }

    function start(getHref, onSelect) {
        if (document.getElementById("vip-jx-picker-style")) return;
        const style = document.createElement("style");
        style.id = "vip-jx-picker-style";
        style.textContent = CSS;
        document.documentElement.appendChild(style);
        let lastPanel = null;
        let lastSelected = null;
        let lastHeight = 0;
        let wasOpen = false;
        let scheduled = false;
        let disposed = false;
        let centerTimer = null;

        function refresh() {
            scheduled = false;
            if (disposed) return;
            const panel = document.querySelector(".llqplayer-home");
            if (!panel) {wasOpen = false;return;}
            if (!panel.classList.contains("vip-jx-picker")) panel.classList.add("vip-jx-picker");
            const open = panel.classList.contains("show");
            if (!open) {clearTimeout(centerTimer);wasOpen = false;return;}
            // 首尾集也留出滚动空间，避免第 1/最后一集只能贴边。
            const edgeSpace = Math.max(0, panel.clientHeight / 2 - 80) + "px";
            if (panel.style.getPropertyValue("--vip-jx-edge-space") !== edgeSpace) {
                panel.style.setProperty("--vip-jx-edge-space", edgeSpace);
            }
            const items = Array.from(panel.querySelectorAll(ITEM_SELECTOR));
            const identity = episodeIdentity(getHref());
            let remembered = "";
            try {remembered = identity ? localStorage.getItem(STORE_KEY + ":" + identity.series) || "" : "";} catch (e) {}
            const selected = currentItem(items, getHref(), remembered);
            items.forEach((item) => {
                const current = item === selected;
                if (item.classList.contains("vip-jx-current") !== current) item.classList.toggle("vip-jx-current", current);
                if (item.getAttribute("aria-current") !== (current ? "true" : "false")) item.setAttribute("aria-current", current ? "true" : "false");
                item.setAttribute("role", "button");
                item.tabIndex = 0;
            });
            const close = panel.querySelector(".home-x");
            if (close) {close.setAttribute("role", "button");close.setAttribute("aria-label", "关闭选集");close.tabIndex = 0;}
            if (selected && identity) {
                try {
                    const key = STORE_KEY + ":" + identity.series;
                    const value = itemHref(selected);
                    if (localStorage.getItem(key) !== value) localStorage.setItem(key, value);
                } catch (e) {}
            }
            if (selected && (!wasOpen || panel !== lastPanel || selected !== lastSelected || lastHeight !== panel.clientHeight)) {
                const center = () => {
                    if (!disposed && panel.classList.contains("show") && selected.isConnected && selected === lastSelected) {
                        panel.scrollTop = centeredScrollTop(panel, selected);
                    }
                };
                requestAnimationFrame(center);
                // 上游父容器可能仍有 500ms 入场动画，再校准一次，不持续抢用户滚动。
                clearTimeout(centerTimer);
                centerTimer = setTimeout(center, 650);
            }
            lastHeight = panel.clientHeight;
            lastPanel = panel;
            lastSelected = selected;
            wasOpen = true;
        }

        function schedule() {
            if (!scheduled && !disposed) {scheduled = true;requestAnimationFrame(refresh);}
        }
        function onClick(event) {
            const item = event.target.closest && event.target.closest(ITEM_SELECTOR);
            if (!item || !item.closest(".vip-jx-picker")) return;
            const href = itemHref(item);
            if (href && onSelect(href)) {event.preventDefault();event.stopImmediatePropagation();}
        }
        function onKey(event) {
            const item = event.target.closest && event.target.closest(".vip-jx-picker li[role=button],.vip-jx-picker .home-x");
            if (item && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault();event.stopPropagation();item.click();
            }
        }
        const observer = new MutationObserver(schedule);
        // 只观察结构及 show/active 类，不观察自己写的 aria/role，避免刷新循环。
        observer.observe(document.documentElement, {childList:true, subtree:true, attributes:true, attributeFilter:["class"]});
        document.addEventListener("click", onClick, true);
        document.addEventListener("keydown", onKey, true);
        const poll = setInterval(schedule, 1000);
        window.addEventListener("beforeunload", () => {
            disposed = true;observer.disconnect();clearInterval(poll);clearTimeout(centerTimer);
            document.removeEventListener("click", onClick, true);
            document.removeEventListener("keydown", onKey, true);
        }, {once:true});
        schedule();
    }
    return {start: start};
})();

const playerAgent = (function () {
    let danmakuInjectionError = "";
    let adFilterInjectionError = "";
    let fullscreenControlsOwned = false;
    const state = {
        video: null,
        segments: [],
        editingSegments: false,
        keepFullscreen: false,
        outerFullscreen: false,
        autoSkipAds: true,
        resumeTime: 0,
        resumeRestored: false,
        lastReportedTime: -Infinity,
        completed: false,
        playbackId: "",
        href: ""
    };

    function inIframe() {
        try {
            return window.top !== window.self;
        } catch (e) {
            return true;
        }
    }

    function send(type, payload) {
        if (!inIframe()) {
            return;
        }
        const message = Object.assign({source: MSG_FROM_PLAYER, type: type,
            href: state.href, playbackId: state.playbackId}, payload || {});
        try {
            window.top.postMessage(message, "*");
        } catch (e) {
        }
    }

    function formatSeconds(value) {
        const total = Math.max(0, Math.round(Number(value) || 0));
        const m = Math.floor(total / 60);
        const s = total % 60;
        return m + ":" + (s < 10 ? "0" : "") + s;
    }

    // 全屏播放时父页面的浮层不会被渲染（只有全屏元素及其子树可见），
    // 所以提示必须画在这一层。
    function toast(text) {
        const node = document.createElement("div");
        node.textContent = text;
        node.style.cssText = "position:fixed;left:50%;top:12%;transform:translateX(-50%);" +
            "z-index:2147483647;padding:9px 18px;border-radius:22px;" +
            "background:rgba(18,20,29,0.88);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);" +
            "border:1px solid rgba(255,255,255,0.15);color:#fff;" +
            "font:600 13px/1.4 -apple-system,BlinkMacSystemFont,\"PingFang SC\",\"Microsoft YaHei\",sans-serif;" +
            "pointer-events:none;box-shadow:0 12px 32px rgba(0,0,0,0.45),0 2px 8px rgba(0,0,0,0.2);letter-spacing:0.3px;";
        (document.body || document.documentElement).appendChild(node);
        setTimeout(() => {
            if (node.parentNode) {
                node.parentNode.removeChild(node);
            }
        }, 1800);
    }

    function markSegment(id, which) {
        if (!state.video || state.video.readyState === 0) {
            toast("播放器尚未就绪");
            return;
        }
        const time = Math.round(state.video.currentTime * 10) / 10;
        if (!Number.isFinite(time) || (which !== "start" && which !== "end")) return;
        send("segment-mark", {id: id, which: which, time: time});
    }

    function restoreProgress() {
        const video = state.video;
        if (!video || !state.playbackId || video.readyState === 0 ||
            !Number.isFinite(video.duration) || video.duration <= 0) return false;
        if (!state.resumeRestored) {
            state.resumeRestored = true;
            if (state.resumeTime > 0) {
                video.currentTime = Math.min(state.resumeTime, video.duration);
                toast("已恢复到 " + formatSeconds(video.currentTime));
            }
        }
        return true;
    }

    function reportProgress(force) {
        const video = state.video;
        if (!video || !state.playbackId || !state.resumeRestored || state.completed ||
            !Number.isFinite(video.duration) || video.duration <= 0 ||
            !Number.isFinite(video.currentTime)) return;
        const time = Math.round(video.currentTime * 10) / 10;
        if (!force && Math.abs(time - state.lastReportedTime) < PROGRESS_REPORT_SECONDS) return;
        state.lastReportedTime = time;
        state.resumeTime = time;
        send("progress", {time: time, duration: video.duration});
    }

    function finishEpisode(reason) {
        if (!state.playbackId || state.completed || !state.video) return;
        state.completed = true;
        if (reason === "segment") {
            state.video.pause();
            state.video.currentTime = state.video.duration;
        }
        send("ended", {reason: reason, time: state.video.currentTime, duration: state.video.duration});
    }

    function onTimeUpdate() {
        if (!restoreProgress() || state.completed) return;
        const video = state.video;
        if (!state.editingSegments) {
            const target = playbackRules.skipTarget(state.segments, video.currentTime, video.duration);
            if (target === -1 || target !== null && target >= video.duration) {
                finishEpisode("segment");
                return;
            }
            if (target !== null) {
                video.currentTime = target;
                toast("已跳过片段");
                reportProgress(true);
                return;
            }
        }
        reportProgress(false);
    }

    function onEnded() {
        finishEpisode("natural");
    }

    function onPause() {
        reportProgress(true);
    }

    function onPlay() {
        if (state.completed && state.video.currentTime < state.video.duration) {
            state.completed = false;
            send("restarted", {});
        }
        onTimeUpdate();
    }

    function findPlayerVideo() {
        return document.querySelector(".llqplayer-video-current") ||
            document.querySelector(".art-video-player video.art-video") ||
            document.querySelector(".art-video-player video") ||
            document.querySelector("video");
    }

    function updateFullscreenButtons() {
        const controlled = state.keepFullscreen || state.outerFullscreen;
        if (!controlled && !fullscreenControlsOwned) return;
        const legacyEnter = document.querySelector(".llqplayer-full-icon");
        const legacyExit = document.querySelector(".llqplayer-fulloff-icon");
        const artRoot = document.querySelector(".art-control-fullscreen");
        const artEnter = artRoot && artRoot.querySelector && artRoot.querySelector(".art-icon-fullscreenOn");
        const artExit = artRoot && artRoot.querySelector && artRoot.querySelector(".art-icon-fullscreenOff");
        if (controlled) {
            if (legacyEnter) legacyEnter.style.display = state.outerFullscreen ? "none" : "inline-block";
            if (legacyExit) legacyExit.style.display = state.outerFullscreen ? "inline-block" : "none";
            if (artEnter) artEnter.style.display = state.outerFullscreen ? "none" : "flex";
            if (artExit) artExit.style.display = state.outerFullscreen ? "flex" : "none";
            if (artRoot && artRoot.setAttribute) {
                artRoot.setAttribute("aria-label", state.outerFullscreen ? "退出全屏" : "全屏");
            }
        } else {
            if (legacyEnter) legacyEnter.style.removeProperty("display");
            if (legacyExit) legacyExit.style.removeProperty("display");
            if (artEnter) artEnter.style.removeProperty("display");
            if (artExit) artExit.style.removeProperty("display");
        }
        fullscreenControlsOwned = controlled;
    }

    function onFullscreenClick(event) {
        if (!inIframe() || !(state.keepFullscreen || state.outerFullscreen)) return;
        const button = event.target.closest &&
            event.target.closest(".llqplayer-full-icon,.llqplayer-fulloff-icon,.art-control-fullscreen");
        if (!button) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        send("toggle-fullscreen", {});
    }

    function syncAdFilterConfig() {
        if (typeof CustomEvent !== "function") return;
        try {
            document.dispatchEvent(new CustomEvent("vip-jx-ad-filter-config", {
                detail: JSON.stringify({enabled: state.autoSkipAds})
            }));
        } catch (e) {}
    }

    function attach(video) {
        if (!video || video === state.video) return;
        const listeners = [
            ["timeupdate", onTimeUpdate], ["ended", onEnded], ["loadedmetadata", onTimeUpdate],
            ["canplay", onTimeUpdate], ["pause", onPause], ["play", onPlay]
        ];
        if (state.video) {
            listeners.forEach(([type, fn]) => {
                state.video.removeEventListener(type, fn);
            });
        }
        state.video = video;
        state.resumeRestored = false;
        listeners.forEach(([type, fn]) => {
            video.addEventListener(type, fn);
        });
        sanitizeExistingDanmaku();
        updateFullscreenButtons();
        send("ready", {duration: video.duration || 0});
        onTimeUpdate();
    }

    function applyConfig(msg) {
        const sessionChanged = state.playbackId !== msg.playbackId;
        state.playbackId = String(msg.playbackId || "");
        state.segments = Array.isArray(msg.segments) ? msg.segments : [];
        state.editingSegments = !!msg.editingSegments;
        state.keepFullscreen = !!msg.keepFullscreen;
        state.outerFullscreen = !!msg.outerFullscreen;
        if (typeof msg.autoSkipAds === "boolean") {
            state.autoSkipAds = msg.autoSkipAds;
            syncAdFilterConfig();
        }
        updateFullscreenButtons();
        if (sessionChanged) {
            state.resumeTime = Number.isFinite(msg.resumeTime) && msg.resumeTime > 0 ? msg.resumeTime : 0;
            state.resumeRestored = false;
            state.lastReportedTime = -Infinity;
            state.completed = false;
        }
        if (state.video && state.video.ended) {
            onEnded();
        } else {
            onTimeUpdate();
        }
    }

    // 此函数同时用于主世界取值；不依赖播放器代理的闭包，也不改变播放或弹幕状态。
    function readDanmakuState() {
        const player = window.FFSir && window.FFSir.dp;
        const dm = player && player.danmaku;
        const artRoot = document.querySelector(".art-video-player");
        const video = player && player.video ||
            (artRoot && artRoot.querySelector && artRoot.querySelector("video")) ||
            document.querySelector("video");
        const dan = dm && Array.isArray(dm.dan) ? dm.dan : null;
        const status = window.__vipJxDanmakuStatus;
        const adStatus = window.__vipJxAdFilterStatus;
        const container = document.querySelector(".llqplayer-danmaku") || document.querySelector(".art-danmuku");
        const style = container && window.getComputedStyle(container);
        const sample = (item) => item ? {
            time: Number.isFinite(item.time) ? item.time : null,
            type: item.type,
            text: typeof item.text === "string" ? item.text.slice(0, 100) : null
        } : null;
        return {
            hasPlayer: !!(player || artRoot),
            playerKind: player ? "llqplayer" : (artRoot ? "artplayer" : "unknown"),
            injected: !!window.__vipJxDanmakuInjected,
            parseHookActive: !!status && status.parse === JSON.parse,
            repairChecks: status ? status.checks : null,
            repairTimerActive: status ? status.timerActive : null,
            repairError: status ? status.lastError : null,
            adFilter: adStatus ? {
                enabled: !!adStatus.enabled,
                xhrHooked: !!adStatus.xhrHooked,
                fetchHooked: !!adStatus.fetchHooked,
                inspected: adStatus.inspected,
                filteredPlaylists: adStatus.filteredPlaylists,
                removedBlocks: adStatus.removedBlocks,
                removedSegments: adStatus.removedSegments,
                removedSeconds: adStatus.removedSeconds,
                lastReasons: adStatus.lastReasons
            } : null,
            time: video ? video.currentTime : null,
            videoPaused: video ? video.paused : null,
            showing: dm ? dm.showing : null,
            danmakuPaused: dm ? dm.paused : null,
            index: dm ? dm.danIndex : null,
            count: dan ? dan.length : null,
            invalid: dan ? dan.filter((item) => !item || !Number.isFinite(item.time) ||
                typeof item.text !== "string" || !item.text.trim()).length : null,
            head: dan ? dan.slice(0, 3).map(sample) : [],
            next: dan ? dan.slice(dm.danIndex, dm.danIndex + 3).map(sample) : [],
            nodes: document.querySelectorAll(".llqplayer-danmaku-move").length,
            container: style ? {
                display: style.display, visibility: style.visibility, opacity: style.opacity,
                width: style.width, height: style.height
            } : null
        };
    }

    function diagnoseDanmaku(requestId) {
        let page = null;
        const onReply = (event) => {
            if (typeof event.detail !== "string") return;
            const response = JSON.parse(event.detail);
            if (response.requestId === requestId) page = response.page;
        };
        document.addEventListener("vip-jx-danmaku-diagnosed", onReply);
        try {
            // CustomEvent 同步派发；字符串 detail 可跨用户脚本隔离环境传递。
            document.dispatchEvent(new CustomEvent("vip-jx-danmaku-diagnose", {detail: requestId}));
        } finally {
            document.removeEventListener("vip-jx-danmaku-diagnosed", onReply);
        }
        return {
            playerVersion: SCRIPT_VERSION,
            agentHasPlayer: !!(window.FFSir && window.FFSir.dp),
            mainWorldResponded: page !== null,
            injectionError: danmakuInjectionError,
            adFilterInjectionError: typeof adFilterInjectionError === "string" ? adFilterInjectionError : "",
            page: page
        };
    }

    // 纯函数：检测并过滤 HLS media playlist (m3u8) 中的插播广告切片。
    // 不依赖闭包，可序列化注入页面主世界，也可独立单元测试。
    function filterM3u8Playlist(text, playlistUrl) {
        if (typeof text !== "string" || !text.trimStart().startsWith("#EXTM3U")) {
            return {changed: false, text: text, removedBlocks: 0, removedSegments: 0, removedSeconds: 0, reasons: []};
        }
        if (/#EXT-X-STREAM-INF/i.test(text) || !/#EXTINF:/i.test(text)) {
            return {changed: false, text: text, removedBlocks: 0, removedSegments: 0, removedSeconds: 0, reasons: []};
        }

        const rawLines = text.split(/\r?\n/);
        const headerLines = [];
        const blocks = [];
        let curBlock = null;
        let seenSegmentOrDisc = false;
        let pendingLines = [];
        let pendingDuration = 0;
        let activeKey = "";
        let activeMap = "";
        let hasEndList = false;
        let runningTime = 0;

        function startBlock(hadDisc) {
            curBlock = {
                index: blocks.length,
                hadDiscontinuityBefore: !!hadDisc,
                segments: [],
                duration: 0,
                startTime: runningTime,
                endTime: runningTime
            };
            blocks.push(curBlock);
        }

        function extractInfo(uri) {
            let host = "";
            let pathname = uri;
            try {
                const parsed = playlistUrl ? new URL(uri, playlistUrl) : new URL(uri);
                host = parsed.host.toLowerCase();
                pathname = parsed.pathname;
            } catch (e) {
                pathname = uri.split(/[?#]/)[0];
            }
            const slash = pathname.lastIndexOf("/");
            const dir = slash >= 0 ? pathname.slice(0, slash + 1) : "";
            const file = slash >= 0 ? pathname.slice(slash + 1) : pathname;
            const pattern = file
                .replace(/[a-f0-9]{16,}/gi, "<hex>")
                .replace(/\d+/g, "#");
            const adKeyword = /(?:^|\/)(?:ad|ads|adv|advert|adverts|guanggao|gg)(?:\/|$|[._-])/i.test(pathname) ||
                /(?:^|[._-])(?:ad|ads|adv|guanggao)(?:[._-]|\d+\.)/i.test(file);
            return {
                host: host,
                dir: dir,
                file: file,
                pattern: pattern,
                signature: host + "|" + dir + "|" + pattern,
                adKeyword: adKeyword
            };
        }

        for (let i = 0; i < rawLines.length; i++) {
            const line = rawLines[i];
            const trimmed = line.trim();
            if (!trimmed) continue;

            if (trimmed === "#EXT-X-ENDLIST") {
                hasEndList = true;
                continue;
            }
            if (trimmed === "#EXT-X-DISCONTINUITY") {
                seenSegmentOrDisc = true;
                if (!curBlock || curBlock.segments.length > 0) {
                    startBlock(true);
                } else {
                    curBlock.hadDiscontinuityBefore = true;
                }
                continue;
            }
            if (trimmed.startsWith("#")) {
                if (trimmed.startsWith("#EXT-X-KEY:")) activeKey = line;
                if (trimmed.startsWith("#EXT-X-MAP:")) activeMap = line;
                if (trimmed.startsWith("#EXTINF:")) {
                    const dur = parseFloat(trimmed.slice(8));
                    pendingDuration = Number.isFinite(dur) && dur > 0 ? dur : 0;
                    seenSegmentOrDisc = true;
                    pendingLines.push(line);
                    continue;
                }
                if (!seenSegmentOrDisc) {
                    headerLines.push(line);
                } else {
                    pendingLines.push(line);
                }
                continue;
            }

            seenSegmentOrDisc = true;
            if (!curBlock) startBlock(false);
            const info = extractInfo(trimmed);
            curBlock.segments.push({
                lines: pendingLines.concat(line),
                duration: pendingDuration,
                startTime: runningTime,
                keyLine: activeKey,
                mapLine: activeMap,
                info: info
            });
            curBlock.duration += pendingDuration;
            runningTime += pendingDuration;
            curBlock.endTime = runningTime;
            pendingLines = [];
            pendingDuration = 0;
        }

        while (blocks.length && blocks[blocks.length - 1].segments.length === 0) {
            blocks.pop();
        }

        const totalDuration = runningTime;
        if (!blocks.length || totalDuration < 120 || (!hasEndList && totalDuration < 300)) {
            return {changed: false, text: text, removedBlocks: 0, removedSegments: 0, removedSeconds: 0, reasons: []};
        }

        const globalSigDur = Object.create(null);
        const globalHostDirDur = Object.create(null);
        blocks.forEach((b) => {
            const sigDur = Object.create(null);
            const hdDur = Object.create(null);
            let adHits = 0;
            b.segments.forEach((seg) => {
                const d = seg.duration || 1;
                const s = seg.info.signature;
                const hd = seg.info.host + "|" + seg.info.dir;
                sigDur[s] = (sigDur[s] || 0) + d;
                hdDur[hd] = (hdDur[hd] || 0) + d;
                globalSigDur[s] = (globalSigDur[s] || 0) + d;
                globalHostDirDur[hd] = (globalHostDirDur[hd] || 0) + d;
                if (seg.info.adKeyword) adHits++;
            });
            b.dominantSig = Object.keys(sigDur).sort((a, c) => sigDur[c] - sigDur[a])[0] || "";
            b.dominantHostDir = Object.keys(hdDur).sort((a, c) => hdDur[c] - hdDur[a])[0] || "";
            b.hasAdKeyword = adHits > 0 && adHits >= Math.ceil(b.segments.length / 2);
        });
        const mainSig = Object.keys(globalSigDur).sort((a, c) => globalSigDur[c] - globalSigDur[a])[0] || "";
        const mainHostDir = Object.keys(globalHostDirDur).sort((a, c) => globalHostDirDur[c] - globalHostDirDur[a])[0] || "";

        const removedReasons = [];
        let removedBlocksCount = 0;
        let removedSegmentsCount = 0;
        let removedSeconds = 0;

        if (blocks.length >= 2) {
            const LONG_BLOCK_SEC = 90;
            blocks.forEach((b, idx) => {
                if (b.duration <= 0 || b.duration > 90 || b.duration >= totalDuration * 0.25) return;

                let leftLongIdx = -1;
                for (let j = idx - 1; j >= 0; j--) {
                    if (blocks[j].duration >= LONG_BLOCK_SEC) { leftLongIdx = j; break; }
                }
                let rightLongIdx = -1;
                for (let j = idx + 1; j < blocks.length; j++) {
                    if (blocks[j].duration >= LONG_BLOCK_SEC) { rightLongIdx = j; break; }
                }

                let reason = "";
                if (b.hasAdKeyword) {
                    reason = "discontinuity-ad-keyword";
                } else if (leftLongIdx !== -1 && rightLongIdx !== -1) {
                    let gapDuration = 0;
                    let gapSegments = 0;
                    for (let j = leftLongIdx + 1; j < rightLongIdx; j++) {
                        gapDuration += blocks[j].duration;
                        gapSegments += blocks[j].segments.length;
                    }
                    const differsFromMain = b.dominantSig !== mainSig && b.dominantHostDir !== mainHostDir;
                    const leftLong = blocks[leftLongIdx];
                    const rightLong = blocks[rightLongIdx];
                    const differsFromFlanks = b.dominantSig !== leftLong.dominantSig && b.dominantSig !== rightLong.dominantSig;
                    if (differsFromMain && differsFromFlanks && gapDuration <= 90) {
                        reason = "discontinuity-middle-foreign";
                    } else if (b.duration >= 2 && gapDuration <= 90 && gapSegments <= 25) {
                        reason = "discontinuity-middle-short";
                    }
                } else if (totalDuration >= 300 && b.duration <= 60 &&
                    (idx === 0 || idx === blocks.length - 1)) {
                    const neighbor = idx === 0 ? blocks[1] : blocks[idx - 1];
                    if (neighbor && neighbor.duration >= 120 &&
                        b.dominantSig !== mainSig && b.dominantHostDir !== mainHostDir) {
                        reason = idx === 0 ? "discontinuity-preroll-foreign" : "discontinuity-postroll-foreign";
                    }
                }

                if (reason) {
                    b.removed = true;
                    removedBlocksCount++;
                    removedSegmentsCount += b.segments.length;
                    removedSeconds += b.duration;
                    removedReasons.push({
                        reason: reason,
                        start: Math.round(b.startTime * 10) / 10,
                        duration: Math.round(b.duration * 10) / 10,
                        segments: b.segments.length
                    });
                }
            });
        } else if (totalDuration >= 300) {
            const segs = blocks[0].segments;
            const runs = [];
            segs.forEach((seg, idx) => {
                const sig = seg.info.signature;
                const prevRun = runs[runs.length - 1];
                if (prevRun && prevRun.sig === sig) {
                    prevRun.endIdx = idx;
                    prevRun.duration += seg.duration;
                    if (seg.info.adKeyword) prevRun.adHits++;
                } else {
                    runs.push({
                        sig: sig,
                        startIdx: idx,
                        endIdx: idx,
                        startTime: seg.startTime,
                        duration: seg.duration,
                        adHits: seg.info.adKeyword ? 1 : 0
                    });
                }
            });
            for (let r = 0; r < runs.length; r++) {
                const run = runs[r];
                const count = run.endIdx - run.startIdx + 1;
                if (run.duration <= 0 || run.duration > 60) continue;
                const prevRun = r > 0 ? runs[r - 1] : null;
                const nextRun = r < runs.length - 1 ? runs[r + 1] : null;
                const isAdKw = run.adHits >= Math.ceil(count / 2);
                const sandwichedBySameMain = !!(prevRun && nextRun &&
                    prevRun.sig === nextRun.sig &&
                    prevRun.duration >= 120 && nextRun.duration >= 120 &&
                    run.sig !== prevRun.sig);
                if (isAdKw || sandwichedBySameMain) {
                    for (let k = run.startIdx; k <= run.endIdx; k++) {
                        segs[k].removed = true;
                    }
                    removedBlocksCount++;
                    removedSegmentsCount += count;
                    removedSeconds += run.duration;
                    removedReasons.push({
                        reason: isAdKw ? "inline-ad-keyword" : "inline-middle-foreign",
                        start: Math.round(run.startTime * 10) / 10,
                        duration: Math.round(run.duration * 10) / 10,
                        segments: count
                    });
                }
            }
        }

        if (removedSegmentsCount === 0) {
            return {changed: false, text: text, removedBlocks: 0, removedSegments: 0, removedSeconds: 0, reasons: []};
        }

        const out = headerLines.slice();
        let emittedKey = "";
        let emittedMap = "";
        let emittedAnySegment = false;
        let needDiscontinuity = false;

        for (let i = 0; i < headerLines.length; i++) {
            const t = headerLines[i].trim();
            if (t.startsWith("#EXT-X-KEY:")) emittedKey = headerLines[i];
            if (t.startsWith("#EXT-X-MAP:")) emittedMap = headerLines[i];
        }

        blocks.forEach((b) => {
            if (b.removed) {
                if (emittedAnySegment) needDiscontinuity = true;
                return;
            }
            if (b.hadDiscontinuityBefore && emittedAnySegment) {
                needDiscontinuity = true;
            }
            b.segments.forEach((seg) => {
                if (seg.removed) {
                    if (emittedAnySegment) needDiscontinuity = true;
                    return;
                }
                if (needDiscontinuity) {
                    out.push("#EXT-X-DISCONTINUITY");
                    needDiscontinuity = false;
                }
                const hasInlineKey = seg.lines.some((l) => l.trim().startsWith("#EXT-X-KEY:"));
                const hasInlineMap = seg.lines.some((l) => l.trim().startsWith("#EXT-X-MAP:"));
                if (seg.keyLine && seg.keyLine !== emittedKey && !hasInlineKey) {
                    out.push(seg.keyLine);
                    emittedKey = seg.keyLine;
                }
                if (seg.mapLine && seg.mapLine !== emittedMap && !hasInlineMap) {
                    out.push(seg.mapLine);
                    emittedMap = seg.mapLine;
                }
                seg.lines.forEach((l) => {
                    const lt = l.trim();
                    if (lt.startsWith("#EXT-X-KEY:")) emittedKey = l;
                    if (lt.startsWith("#EXT-X-MAP:")) emittedMap = l;
                    out.push(l);
                });
                emittedAnySegment = true;
            });
        });

        if (hasEndList) out.push("#EXT-X-ENDLIST");
        return {
            changed: true,
            text: out.join("\n"),
            removedBlocks: removedBlocksCount,
            removedSegments: removedSegmentsCount,
            removedSeconds: Math.round(removedSeconds * 10) / 10,
            reasons: removedReasons
        };
    }

    // 在页面主世界拦截 XHR 与 fetch 返回的 m3u8 播放列表，实时剔除中间插播广告切片。
    function injectMainWorldAdFilter() {
        try {
            const root = document.head || document.documentElement;
            if (!root) return;
            const script = document.createElement("script");
            script.textContent = `
            (function() {
                if (window.__vipJxAdFilterInjected) return;
                window.__vipJxAdFilterInjected = true;

                const filterM3u8 = ${filterM3u8Playlist.toString()};
                const status = window.__vipJxAdFilterStatus = {
                    enabled: ${state.autoSkipAds ? "true" : "false"},
                    xhrHooked: false,
                    fetchHooked: false,
                    inspected: 0,
                    filteredPlaylists: 0,
                    removedBlocks: 0,
                    removedSegments: 0,
                    removedSeconds: 0,
                    lastReasons: []
                };

                document.addEventListener("vip-jx-ad-filter-config", (event) => {
                    try {
                        const cfg = JSON.parse(String(event.detail || "{}"));
                        if (typeof cfg.enabled === "boolean") status.enabled = cfg.enabled;
                    } catch (e) {}
                });

                function recordFilter(result) {
                    status.filteredPlaylists++;
                    status.removedBlocks += result.removedBlocks;
                    status.removedSegments += result.removedSegments;
                    status.removedSeconds = Math.round((status.removedSeconds + result.removedSeconds) * 10) / 10;
                    status.lastReasons = result.reasons.slice(0, 10);
                    try {
                        document.dispatchEvent(new CustomEvent("vip-jx-ad-filtered", {
                            detail: JSON.stringify({
                                removedBlocks: result.removedBlocks,
                                removedSegments: result.removedSegments,
                                removedSeconds: result.removedSeconds,
                                reasons: result.reasons
                            })
                        }));
                    } catch (e) {}
                }

                function processPlaylistText(rawText, url) {
                    if (!status.enabled || typeof rawText !== "string") return null;
                    if (!rawText.trimStart().startsWith("#EXTM3U")) return null;
                    status.inspected++;
                    const result = filterM3u8(rawText, url);
                    if (!result || !result.changed) return null;
                    recordFilter(result);
                    return result.text;
                }

                // 1. 拦截 XMLHttpRequest（Hls.js 默认拉取通道）
                if (typeof XMLHttpRequest === "function" && XMLHttpRequest.prototype) {
                    const proto = XMLHttpRequest.prototype;
                    const rawOpen = proto.open;
                    const textDesc = Object.getOwnPropertyDescriptor(proto, "responseText");
                    const respDesc = Object.getOwnPropertyDescriptor(proto, "response");

                    if (rawOpen && textDesc && textDesc.get && respDesc && respDesc.get) {
                        proto.open = function(method, url) {
                            this.__vipJxUrl = typeof url === "string" ? url : String(url || "");
                            this.__vipJxM3u8Done = false;
                            this.__vipJxM3u8Text = null;
                            this.__vipJxM3u8Buf = null;
                            return rawOpen.apply(this, arguments);
                        };

                        function computeFiltered(xhr) {
                            if (xhr.__vipJxM3u8Done) return;
                            if (xhr.readyState !== 4 || xhr.status < 200 || xhr.status >= 300) return;
                            xhr.__vipJxM3u8Done = true;
                            const rt = xhr.responseType;
                            const url = xhr.responseURL || xhr.__vipJxUrl || "";
                            if (rt === "" || rt === "text") {
                                const raw = textDesc.get.call(xhr);
                                const next = processPlaylistText(raw, url);
                                if (next !== null) xhr.__vipJxM3u8Text = next;
                            } else if (rt === "arraybuffer" && typeof TextDecoder === "function" && typeof TextEncoder === "function") {
                                const rawBuf = respDesc.get.call(xhr);
                                if (rawBuf && rawBuf.byteLength > 16 && rawBuf.byteLength < 8 * 1024 * 1024) {
                                    const head = new Uint8Array(rawBuf, 0, Math.min(16, rawBuf.byteLength));
                                    const headStr = String.fromCharCode.apply(null, Array.from(head));
                                    if (headStr.trimStart().startsWith("#EXTM3U")) {
                                        const rawText = new TextDecoder("utf-8").decode(rawBuf);
                                        const next = processPlaylistText(rawText, url);
                                        if (next !== null) xhr.__vipJxM3u8Buf = new TextEncoder().encode(next).buffer;
                                    }
                                }
                            }
                        }

                        Object.defineProperty(proto, "responseText", {
                            configurable: true,
                            enumerable: true,
                            get() {
                                computeFiltered(this);
                                if (this.__vipJxM3u8Text !== null && this.__vipJxM3u8Text !== undefined) {
                                    return this.__vipJxM3u8Text;
                                }
                                return textDesc.get.call(this);
                            }
                        });

                        Object.defineProperty(proto, "response", {
                            configurable: true,
                            enumerable: true,
                            get() {
                                computeFiltered(this);
                                const rt = this.responseType;
                                if ((rt === "" || rt === "text") && this.__vipJxM3u8Text !== null && this.__vipJxM3u8Text !== undefined) {
                                    return this.__vipJxM3u8Text;
                                }
                                if (rt === "arraybuffer" && this.__vipJxM3u8Buf) {
                                    return this.__vipJxM3u8Buf;
                                }
                                return respDesc.get.call(this);
                            }
                        });
                        status.xhrHooked = true;
                    }
                }

                // 2. 拦截 fetch
                if (typeof window.fetch === "function" && typeof Response === "function") {
                    const rawFetch = window.fetch;
                    window.fetch = function(input, init) {
                        return rawFetch.apply(this, arguments).then((res) => {
                            if (!status.enabled || !res || !res.ok) return res;
                            const url = res.url || (typeof input === "string" ? input : (input && input.url) || "");
                            const ct = (res.headers && res.headers.get && res.headers.get("content-type")) || "";
                            const maybeM3u8 = /mpegurl|m3u8/i.test(ct) || /\\.m3u8(?:$|\\?|#)/i.test(url);
                            if (!maybeM3u8) return res;
                            return res.clone().text().then((rawText) => {
                                const next = processPlaylistText(rawText, url);
                                if (next === null) return res;
                                const headers = new Headers(res.headers);
                                headers.delete("content-length");
                                const wrapped = new Response(next, {
                                    status: res.status,
                                    statusText: res.statusText,
                                    headers: headers
                                });
                                try {
                                    Object.defineProperty(wrapped, "url", {value: res.url});
                                } catch (e) {}
                                return wrapped;
                            }).catch(() => res);
                        });
                    };
                    status.fetchHooked = true;
                }
            })();
            `;
            root.appendChild(script);
            script.remove();
        } catch (e) {
            adFilterInjectionError = String(e.message || e);
        }
    }

    // 修复上游弹幕接口在数据头部填充空数组等脏数据，导致播放器在 frame()
    // 循环中进行 undefined <= currentTime 比较时恒为 false 从而死锁的问题。
    // 在现代扩展（如 ScriptCat / Chrome MV3）中，内容脚本运行在隔离沙箱（isolated world），
    // 直接访问 window 拿不到页面主世界的 FFSir 或原生 JSON.parse。
    // 这里采用 DOM <script> 注入技术，直接在页面宿主的主世界（MAIN world）执行拦截与自愈清洗。
    function injectMainWorldDanmakuRepair() {
        try {
            const script = document.createElement("script");
            script.textContent = `
            (function() {
                if (window.__vipJxDanmakuInjected) return;
                window.__vipJxDanmakuInjected = true;

                const readState = ${readDanmakuState.toString()};
                document.addEventListener("vip-jx-danmaku-diagnose", (event) => {
                    if (typeof event.detail !== "string") return;
                    document.dispatchEvent(new CustomEvent("vip-jx-danmaku-diagnosed", {
                        detail: JSON.stringify({requestId: event.detail, page: readState()})
                    }));
                });

                // 1. 劫持主世界 JSON.parse：在播放器接收到弹幕响应的第一时间清洗掉坏数据
                const rawJsonParse = JSON.parse;
                JSON.parse = function(text, reviver) {
                    const res = rawJsonParse.call(this, text, reviver);
                    if (res && typeof res === "object" && Array.isArray(res.danmuku)) {
                        res.danmuku = res.danmuku.filter((item) =>
                            Array.isArray(item) &&
                            typeof item[0] === "number" &&
                            !isNaN(item[0]) &&
                            typeof item[4] === "string" &&
                            item[4].trim() !== ""
                        );
                        res.danmuku.sort((a, b) => a[0] - b[0]);
                    }
                    return res;
                };
                const status = window.__vipJxDanmakuStatus = {
                    parse: JSON.parse, checks: 0, timerActive: true, lastError: ""
                };

                // 2. 主世界内存自愈：若弹幕在注入前已加载，主动清洗 FFSir.dp.danmaku.dan 数组
                function sanitizeInstance() {
                    status.checks++;
                    try {
                        const dm = window.FFSir && window.FFSir.dp && window.FFSir.dp.danmaku;
                        if (!dm || !Array.isArray(dm.dan) || !dm.dan.length) return false;
                        const hasDirty = dm.dan.some((d) =>
                            !d || typeof d.time !== "number" || isNaN(d.time) || !d.text || !d.text.trim()
                        );
                        if (hasDirty) {
                            dm.dan = dm.dan.filter((d) =>
                                d && typeof d.time === "number" && !isNaN(d.time) && d.text && d.text.trim() !== ""
                            );
                            dm.dan.sort((a, b) => a.time - b.time);
                            if (typeof dm.seek === "function") {
                                dm.seek();
                            }
                        }
                        return true;
                    } catch (e) {
                        status.lastError = String(e.message || e);
                        return false;
                    }
                }

                let attempts = 0;
                const timer = setInterval(() => {
                    sanitizeInstance();
                    if (++attempts > 60) {
                        clearInterval(timer);
                        status.timerActive = false;
                    }
                }, 500);
                sanitizeInstance();
            })();
            `;
            (document.head || document.documentElement).appendChild(script);
            script.remove();
        } catch (e) {
            danmakuInjectionError = String(e.message || e);
        }
    }

    function hookDanmakuResponse() {
        injectMainWorldDanmakuRepair();
    }

    function sanitizeExistingDanmaku() {
        injectMainWorldDanmakuRepair();
    }

    function start() {
        injectMainWorldAdFilter();
        hookDanmakuResponse();
        sanitizeExistingDanmaku();
        document.addEventListener("vip-jx-ad-filtered", (event) => {
            try {
                const info = JSON.parse(String(event.detail || "{}"));
                if (info && info.removedBlocks > 0) {
                    toast("已自动过滤 " + info.removedBlocks + " 段流内广告 (约 " + Math.round(info.removedSeconds || 0) + " 秒)");
                }
            } catch (e) {}
        });
        // URLSearchParams 已解码参数；同时识别旧版双重编码地址中的站点 URL。
        try {
            const url = new URL(window.location.href).searchParams.get("url") || "";
            state.href = /^https?:\/\//i.test(url) ? url : decodeURIComponent(url);
        } catch (e) {
            state.href = "";
        }
        episodePicker.start(() => state.href, (href) => {
            if (inIframe()) {
                let current, target;
                try {current = new URL(state.href);target = new URL(href);} catch (e) {return false;}
                const cover = current.pathname.match(/^\/x\/cover\/([^/]+)\//);
                if (current.hostname !== "v.qq.com" || !cover || target.origin !== current.origin ||
                    target.pathname.indexOf("/x/cover/" + cover[1] + "/") !== 0) return false;
                if (!state.playbackId) {toast("播放器还没连上，请稍后再选集");return true;}
                send("select-episode", {targetHref: href});
            } else {
                const target = new URL(href);
                if (!/^https?:$/.test(target.protocol)) return false;
                window.location.href = DIRECT_PLAYER_URL + encodeURIComponent(href);
            }
            return true;
        });
        document.addEventListener("click", onFullscreenClick, true);
        window.addEventListener("message", (event) => {
            const data = event.data;
            if (event.source !== window.top || !data || data.source !== MSG_FROM_PARENT) {
                return;
            }
            if (data.type === "config") {
                applyConfig(data);
            } else if (data.type === "ping") {
                send("pong", {time: state.video ? state.video.currentTime : 0});
            } else if (data.type === "diagnose" && data.playbackId === state.playbackId) {
                send("diagnostic", {
                    requestId: data.requestId,
                    diagnostics: diagnoseDanmaku(data.requestId)
                });
            } else if (data.type === "request-segment-mark" && data.playbackId === state.playbackId) {
                markSegment(data.id, data.which);
            } else if (data.type === "seek" && data.playbackId === state.playbackId && state.video) {
                if (Number.isFinite(data.time) && data.time >= 0) {
                    const target = Math.max(0, Math.min(data.time, state.video.duration || data.time));
                    state.video.currentTime = target;
                    toast("微调至 " + formatSeconds(target));
                }
            } else if (data.type === "pause" && data.playbackId === state.playbackId && state.video) {
                state.video.pause();
            }
        }, false);

        // 播放器可能换源/切集重建 <video>，所以是持续巡检而不是只找一次
        const poll = setInterval(() => {
            attach(findPlayerVideo());
            sanitizeExistingDanmaku();
            injectMainWorldAdFilter();
        }, 1000);
        attach(findPlayerVideo());

        // 父页面可能比我们晚就绪，握三次手
        send("hello", {});
        setTimeout(() => send("hello", {}), 2000);
        setTimeout(() => send("hello", {}), 6000);
        window.addEventListener("pagehide", () => reportProgress(true));
        document.addEventListener("visibilitychange", () => {
            if (document.hidden) reportProgress(true);
        });
        window.addEventListener("beforeunload", () => {
            reportProgress(true);
            clearInterval(poll);
        });
    }

    return {start: start};
})();

(function () {
    let host = "";
    try {
        host = window.location.hostname;
    } catch (e) {
    }
    const isLegacyPlayer = (host === PLAYER_HOST_SUFFIX || host.endsWith("." + PLAYER_HOST_SUFFIX)) &&
        window.location.pathname.indexOf(PLAYER_PATH_PREFIX) === 0;
    const isAiboxPlayer = host === AIBOX_HOST_SUFFIX || host.endsWith("." + AIBOX_HOST_SUFFIX);
    if (isLegacyPlayer || isAiboxPlayer) {
        playerAgent.start();
    } else {
        superVip.start();
    }
})();

(() => {
  const FEED_URL = "./radar_feed.json";
  const DROP_URL = "./drophunting_feed.json";
  const TRACK_URL = "./tracked_projects.json";
  const DISCOVERY_REMOTE_URL = "https://raw.githubusercontent.com/zyk061030/crypto-radar/discovery-data/discovery_feed.json";
  const DISCOVERY_LOCAL_URL = "./discovery_feed.json";
  const REFRESH_MS = 180_000; // 3 minutes auto-refresh
  const PREF_KEY = "needlepoint_public_prefs_v1";

  const ICONS = {
    shield: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>`,
    warn: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>`,
    ext: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>`,
    copy: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>`,
    check: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>`,
    xLogo: `<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>`,
    globe: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>`
  };

  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(PREF_KEY) || "{}");
  } catch (_) {}

  const state = {
    partition: "x_radar",
    theme: saved.theme || "dark",
    query: "",
    xSort: "new",
    xTag: null,
    xMobilePane: "stream",
    globalShowEn: false,
    tweetShowEn: {},
    expandedSlugs: {},
    dropFilter: "all",
    discChannel: "all",
    drawerSlug: null
  };

  let DATA = {
    meta: { snapshot_at: "--", x_total_projects: 0, x_total_mentions: 0, health_ok: false, health_text: "正在连接云端数据…" },
    yesterday_hot: [],
    all_x_tags: [],
    x_stream_items: [],
    x_top_index: [],
    drophunting_projects: [],
    tracked_projects: [],
    morning_brief: { date: "--", top3_focus: [], overnight_changes: [] },
    discovery_channels: []
  };

  function savePrefs() {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify({ theme: state.theme, hideHighRisk: state.hideHighRisk }));
    } catch (_) {}
  }

  function esc(v) {
    return String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtShortDt(iso) {
    if (!iso) return "近期";
    const s = String(iso).trim();
    if (s.length >= 16) return s.slice(5, 16).replace("T", " ");
    return s;
  }

  function isoSortNum(iso) {
    if (!iso) return 0;
    const digits = String(iso).slice(0, 19).replace(/\D/g, "");
    return digits ? Number(digits) : 0;
  }

  function splitSummary(raw) {
    const cleaned = String(raw || "")
      .replace(/原帖未给官方账号[^。]*。/g, "")
      .replace(/官方账号\s*@\S+[^。]*。/g, "")
      .replace(/无\s*ticker\s*\/\s*CA。?/gi, "")
      .replace(/累计\s*\d+\s*次提及[^。]*。/g, "")
      .replace(/\s+/g, " ")
      .trim();
    const sents = cleaned
      .split("。")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => s + "。");
    if (!sents.length) return { thesis: String(raw || "").slice(0, 220), logs: [] };
    const thesisParts = [];
    const logs = [];
    sents.forEach((sent, idx) => {
      if (idx === 0 || (thesisParts.join("").length < 90 && !/\d{2}\/\d{2}\s+\d{2}:\d{2}/.test(sent))) {
        thesisParts.push(sent);
      } else {
        logs.push(sent);
      }
    });
    let thesis = thesisParts.join("");
    if (thesis.length > 220) thesis = thesis.slice(0, 217) + "…";
    return { thesis, logs: logs.slice(0, 12) };
  }

  /**
   * Auto-adapts BOTH our standard `radar_feed.json` and Muse's native `PROJECTS` schema,
   * and fuses `discovery_feed.json` (GitHub PR / CT Logs / DeFiLlama / Major-6 Spot Gate).
   */
  function normalizeFeed(raw, discRaw, dropRaw, trackRaw) {
    const rawList = Array.isArray(raw) ? raw : raw.projects || raw.PROJECTS || raw.x_stream_items || raw.items || [];
    const genIso = (!Array.isArray(raw) && (raw.generated_at_iso || raw.generated_at || raw.updated_at)) || new Date().toISOString();
    const snapTime = fmtShortDt(genIso);
    const todayStr = String(genIso).slice(0, 10).replace(/-/g, "/");
    const spotSymbols = (discRaw && discRaw.major6_spot_gate && discRaw.major6_spot_gate.symbols) || {};
    const spotExOk = (discRaw && discRaw.major6_spot_gate && discRaw.major6_spot_gate.exchanges_ok) || [];

    const tagSet = new Set();
    const kolStats = new Map();

    const xItems = rawList
      .filter((r) => r && (r.name || r.title || r.project))
      .map((r, idx) => {
        const name = String(r.name || r.title || r.project).trim();
        const slug = String(r.slug || r.id || name.toLowerCase().replace(/[^a-z0-9_-]+/g, "-") || `p-${idx}`);
        const url = String(r.url || r.x_url || r.link || r.official_url || "#").trim();
        const verifiedX = !(url === "#" || url.includes("x.com/search") || url.includes("twitter.com/search"));

        let officialHandle = String(r.official_handle || r.handle || r.twitter || "").trim();
        if (officialHandle && !officialHandle.startsWith("@") && !officialHandle.includes(".")) {
          officialHandle = "@" + officialHandle;
        }
        if (!officialHandle) {
          const m = url.match(/(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{2,20})(?:[/?#]|$)/);
          if (verifiedX && m && !["search", "i", "intent"].includes(m[1].toLowerCase())) {
            officialHandle = "@" + m[1];
          } else if (verifiedX && url.startsWith("http")) {
            try {
              officialHandle = new URL(url).hostname;
            } catch (_) {
              officialHandle = "官方链接";
            }
          } else {
            officialHandle = "X搜索回退·待补官推";
          }
        }

        const firstIso = String(r.first_seen_iso || r.first_seen || r.firstSeen || r.created_at || "").trim();
        const lastIso = String(r.last_seen_iso || r.last_seen || r.lastSeen || r.updated_at || firstIso).trim();
        const { thesis, logs } = r.core_thesis
          ? { thesis: r.core_thesis, logs: Array.isArray(r.timeline_logs) ? r.timeline_logs : [] }
          : splitSummary(r.summary || r.desc || "");

        const rawHandles = r.handles || r.authors_list || r.kols || [];
        const handles = Array.isArray(rawHandles)
          ? rawHandles
              .map((h) =>
                typeof h === "string"
                  ? { name: h, id: h.startsWith("@") ? h : `@${h}` }
                  : { name: String(h.name || h.display || h.id || ""), id: String(h.id || h.handle || "") }
              )
              .filter((h) => h.name || h.id)
          : [];

        handles.forEach((h, hIdx) => {
          const key = (h.id || h.name).trim();
          if (!key) return;
          const prev = kolStats.get(key) || { account: key, name: h.name || key, total_projects: 0, first_mover_hits: 0 };
          prev.total_projects += 1;
          if (hIdx === 0) prev.first_mover_hits += 1;
          kolStats.set(key, prev);
        });

        const tags = Array.isArray(r.tags) ? r.tags.map((t) => String(t).trim()).filter(Boolean) : [];
        tags.forEach((t) => tagSet.add(t));

        const rawTweets = r.tweets || r.posts || [];
        const tweets = Array.isArray(rawTweets)
          ? rawTweets.map((tw, tIdx) => {
              const tZh = String(tw.text_zh || tw.zh || tw.translation || tw.text || "").trim();
              const tEn = String(tw.text_en || tw.en || tw.raw_text || (/[A-Za-z]{4,}/.test(tZh) ? tZh : "")).trim();
              return {
                id: String(tw.id || tw.tweet_id || `${slug}_${tIdx}`),
                who_name: String(tw.who_name || tw.author_name || tw.author || (handles[0] ? handles[0].name : "博主")),
                who_id: String(tw.who_id || tw.author_handle || tw.handle || ""),
                time: fmtShortDt(tw.time || tw.created_at || tw.iso || lastIso),
                text_zh: tZh || tEn,
                text_en: tEn,
                url: String(tw.url || tw.link || tw.orig_url || url)
              };
            })
          : [];

        return {
          slug,
          name,
          is_new: !!(r.is_new || r.fresh || r.isNew),
          high_risk: !!(r.high_risk || r.highRisk || tags.includes("high-risk")),
          verified_x: verifiedX,
          official_handle: officialHandle,
          url,
          ticker: r.ticker ? String(r.ticker).trim() : null,
          ca: r.ca || r.contract ? String(r.ca || r.contract).trim() : null,
          score: Number(r.score ?? r.heat ?? 0),
          mentions: Number(r.mentions ?? r.mention_count ?? Math.max(1, tweets.length)),
          authors: Number(r.authors ?? r.author_count ?? Math.max(1, handles.length)),
          first_seen: fmtShortDt(firstIso),
          first_seen_sort: isoSortNum(firstIso) || (rawList.length - idx),
          last_seen: fmtShortDt(lastIso),
          core_thesis: thesis,
          timeline_logs: logs,
          handles,
          tags,
          tweets,
          curated: !!r.curated,
          curated_reason: r.curated_reason ? String(r.curated_reason).trim() : ""
        };
      });

    // Deduplicate projects by normalized name (keep highest score / most mentions)
    const dedupMap = new Map();
    xItems.forEach((it) => {
      const k = it.name.trim().toLowerCase();
      const prev = dedupMap.get(k);
      if (!prev || it.score > prev.score || (it.score === prev.score && it.mentions > prev.mentions)) {
        dedupMap.set(k, it);
      }
    });
    const dedupItems = [...dedupMap.values()];

    const sortedHot = [...dedupItems].sort((a, b) => b.score - a.score || b.mentions - a.mentions);
    const xTopIndex = sortedHot.slice(0, 40).map((it, idx) => ({
      rank: idx + 1,
      slug: it.slug,
      name: it.name,
      ticker: it.ticker,
      score: it.score,
      updated: it.last_seen,
      verified_x: it.verified_x,
      url: it.url
    }));

    const yesterdayHot = sortedHot.slice(0, 3).map((it, idx) => ({
      rank: idx + 1,
      slug: it.slug,
      name: it.name,
      meta: `${it.mentions} 次提及 · ${it.authors} 人`,
      score: it.score
    }));

    const leaderboard = [...kolStats.values()]
      .sort((a, b) => b.first_mover_hits - a.first_mover_hits || b.total_projects - a.total_projects)
      .slice(0, 30);

    const defaultChannels = [
      { channel_id: "github_prs", name: "GitHub 上游适配器 PR 抢跑流", status: "等待云端首次运行", lead_advantage: "比 DeFiLlama 正式上榜早 24–72 小时发现新项目", items: [] },
      { channel_id: "ct_subdomains", name: "证书透明度子域名雷达 (CT Logs)", status: "等待云端首次运行", lead_advantage: "发推官宣前捕获 claim. / points. / vault. 新入口", items: [] },
      { channel_id: "onchain_vaults", name: "无币新协议与金库异动探针", status: "等待云端首次运行", lead_advantage: "近 14 天新增未发币 DeFi 协议与新开金库", items: [] },
      { channel_id: "topic_sprints", name: "48–72h 热点专题快反追踪舱", status: "交互式公式就绪", lead_advantage: "突发大叙事出现时定向捕捉第一批早期小项目", items: [] }
    ];

    const discChannels =
      (discRaw && Array.isArray(discRaw.discovery_channels) && discRaw.discovery_channels.length && discRaw.discovery_channels) ||
      (!Array.isArray(raw) && Array.isArray(raw.discovery_channels) && raw.discovery_channels.length && raw.discovery_channels) ||
      defaultChannels;

    // Also merge real 6551 OpenTwitter wild-probe hits directly into alpha捕捉 -> 新项目时间线
    const probeCh = discChannels.find((c) => c.channel_id === "topic_sprints");
    const probeHits = (probeCh && Array.isArray(probeCh.items) ? probeCh.items : []).filter(
      (it) => it && it.source === "6551 OpenTwitter" && it.ts_ms
    );
    probeHits.forEach((it, idx) => {
      const mHandle = String(it.title || "").match(/@([A-Za-z0-9_]+)/);
      const handle = mHandle ? `@${mHandle[1]}` : "@6551_probe";
      const slug = `probe-${it.ts_ms}-${idx}`;
      const dtObj = new Date(Number(it.ts_ms) + 8 * 3600 * 1000);
      const isoStr = dtObj.toISOString().slice(0, 19);
      const tagClean = String(it.tag || "6551全网扫雷").replace(/^★+\s*/, "");
      tagSet.add("6551全网扫雷");
      dedupItems.push({
        slug,
        name: `${handle} · ${tagClean}`,
        is_new: true,
        is_6551_probe: true,
        high_risk: false,
        verified_x: true,
        official_handle: handle,
        url: it.url || `https://x.com/${handle.replace(/^@/, "")}`,
        ticker: null,
        ca: null,
        score: 8,
        mentions: 1,
        authors: 1,
        first_seen: it.time || fmtShortDt(isoStr),
        first_seen_sort: isoSortNum(isoStr),
        last_seen: it.time || fmtShortDt(isoStr),
        core_thesis: it.detail || "",
        timeline_logs: [`由 6551 全网双词探针直接捕获（124 博主未提及前抢跑）`],
        handles: [{ name: "6551全网探针", id: handle }],
        tags: ["6551全网扫雷", "early"],
        tweets: [
          {
            id: slug,
            who_name: handle,
            who_id: handle,
            time: it.time || fmtShortDt(isoStr),
            text_zh: it.detail || "",
            text_en: it.detail || "",
            url: it.url || "#"
          }
        ],
        curated: false,
        curated_reason: ""
      });
    });

    // 2. Build CryptoRank-style DropHunting projects (checked against Major-6 Spot Gate)
    const dropList = (dropRaw && Array.isArray(dropRaw.projects) ? dropRaw.projects : []).map((p) => {
      const tk = p.ticker ? String(p.ticker).replace(/^\$/, "").toUpperCase() : null;
      const listedEx = tk && spotSymbols[tk] ? spotSymbols[tk] : [];
      return {
        ...p,
        ticker: tk,
        archived: listedEx.length > 0,
        listed_exchanges: listedEx
      };
    });

    // 3. Build Curated Deep-Tracked Projects (auto-enriched with live CT Logs subdomain hits!)
    const ctCh = discChannels.find((c) => c.channel_id === "ct_subdomains");
    const ctItems = ctCh && Array.isArray(ctCh.items) ? ctCh.items : [];
    const trackedList = (trackRaw && Array.isArray(trackRaw.items) ? trackRaw.items : []).map((t) => {
      const dom = String(t.domain || "").toLowerCase();
      const matchedCt = dom ? ctItems.filter((c) => String(c.domain || "").toLowerCase() === dom || String(c.host || "").toLowerCase().endsWith(dom)) : [];
      return {
        ...t,
        live_ct_hits: matchedCt.slice(0, 3)
      };
    });

    // Morning Brief: prefer Muse's generated brief if present, else auto-pick top 3
    const mbRaw = !Array.isArray(raw) && raw.morning_brief ? raw.morning_brief : null;
    const morningBrief = {
      date: (mbRaw && mbRaw.date) || todayStr,
      top3_focus:
        (mbRaw && Array.isArray(mbRaw.top3_focus) && mbRaw.top3_focus.length && mbRaw.top3_focus) ||
        sortedHot
          .filter((it) => !it.high_risk)
          .slice(0, 3)
          .map((it) => ({
            slug: it.slug,
            name: it.name,
            archetype: it.tags.slice(0, 2).join(" · ") || "热门早期项目",
            focus_question: it.core_thesis
          })),
      overnight_changes:
        (mbRaw && Array.isArray(mbRaw.overnight_changes) && mbRaw.overnight_changes.length && mbRaw.overnight_changes) || [
          `云端 Muse 当前累计追踪 ${dedupItems.length} 个项目、${dedupItems.reduce((s, x) => s + x.mentions, 0)} 次有效提及`,
          `六大所现货闸门在线：${spotExOk.length}/6 家交易所，已自动守护大项目空投盘`,
          `昨日最热前列：${yesterdayHot.map((y) => y.name).join("、") || "同步中"}`
        ]
    };

    return {
      meta: {
        snapshot_at: `${snapTime}（云端）`,
        x_total_projects: dedupItems.length,
        x_total_mentions: dedupItems.reduce((s, x) => s + x.mentions, 0),
        health_ok: dedupItems.length > 0,
        health_text: dedupItems.length > 0 ? `云端同步正常 · ${dedupItems.length} 项目` : "已连接但暂无项目数据",
        spot_ex_ok: spotExOk.length
      },
      yesterday_hot: yesterdayHot,
      all_x_tags: [...tagSet].sort(),
      x_stream_items: dedupItems,
      x_top_index: xTopIndex,
      drophunting_projects: dropList,
      tracked_projects: trackedList,
      morning_brief: morningBrief,
      discovery_channels: discChannels
    };
  }

  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme);
    document.querySelectorAll("[data-theme-btn]").forEach((b) => {
      b.classList.toggle("active", b.dataset.themeBtn === state.theme);
    });
    const hideBtn = document.getElementById("btn-hide-high-risk");
    if (hideBtn) {
      hideBtn.classList.toggle("active", state.hideHighRisk);
      hideBtn.setAttribute("aria-pressed", String(state.hideHighRisk));
    }
  }

  function updateBadges() {
    document.getElementById("rail-snap-time").textContent = `更新 ${DATA.meta.snapshot_at}`;
    document.getElementById("badge-x-count").textContent = DATA.meta.x_total_projects;
    const dropEl = document.getElementById("badge-drop");
    if (dropEl) dropEl.textContent = (DATA.drophunting_projects || []).filter((p) => !p.archived).length;
    const trkEl = document.getElementById("badge-tracked");
    if (trkEl) trkEl.textContent = (DATA.tracked_projects || []).length;
    document.getElementById("rail-health-text").textContent = DATA.meta.health_text;
    document.getElementById("rail-health-dot").style.background = DATA.meta.health_ok ? "var(--sig-safe)" : "var(--sig-warn)";
  }

  function renderXRadar() {
    const yh = DATA.yesterday_hot || [];
    document.getElementById("yesterday-bar").innerHTML =
      `<strong style="color:var(--ink-secondary);">昨日最热：</strong>` +
      (yh.length
        ? yh
            .map(
              (y) => `
                <button class="yh-item" type="button" data-jump-slug="${esc(y.slug)}">
                  <span class="num" style="color:var(--accent-ink);font-weight:700;">#${y.rank}</span>
                  <strong>${esc(y.name)}</strong>
                  <span style="color:var(--ink-muted);font-size:12.5px;">${esc(y.meta)}</span>
                </button>
              `
            )
            .join("")
        : `<span style="color:var(--ink-muted);">暂无数据</span>`);

    document.getElementById("tag-btn-label").textContent = `按标签筛选 (${DATA.all_x_tags.length})`;
    document.getElementById("tag-grid").innerHTML = DATA.all_x_tags
      .map((t) => `<button class="tag-chip ${state.xTag === t ? "active" : ""}" type="button" data-pick-tag="${esc(t)}">${esc(t)}</button>`)
      .join("");
    document.getElementById("active-tag-holder").innerHTML = state.xTag
      ? `<span class="pill pill-accent">标签: ${esc(state.xTag)} <button type="button" style="border:none;background:none;color:inherit;cursor:pointer;padding:2px 6px;" id="btn-inline-clear-tag">×</button></span>`
      : "";
    document.getElementById("btn-translate-all").textContent = state.globalShowEn ? "全部切回中文译文" : "全部显示英文原帖";

    const streamEl = document.getElementById("x-stream-list");
    const q = state.query.trim().toLowerCase();
    const ONE_WAVE_TAGS = new Set(["meme", "nft", "agent-mint", "high-risk"]);
    const QUALITY_TAGS = new Set(["early", "mechanism", "testnet", "points", "tge", "airdrop", "whitelist", "waitlist", "launchpad"]);

    const isCuratedItem = (item) => {
      if (item.is_6551_probe) return false;
      if (item.curated) return true;
      if (item.high_risk) return false;
      const lowerTags = (item.tags || []).map((t) => t.toLowerCase());
      if (lowerTags.some((t) => ONE_WAVE_TAGS.has(t))) return false;
      const hasQualityTag = lowerTags.some((t) => QUALITY_TAGS.has(t));
      const multiWitness = item.authors >= 2 || item.mentions >= 3;
      return item.verified_x && (multiWitness || item.score >= 10) && (hasQualityTag || item.score >= 12);
    };

    const curatedScore = (item) =>
      (item.curated ? 100 : 0) +
      item.authors * 12 +
      item.score * 2 +
      Math.min(item.mentions, 20) +
      ((item.tags || []).some((t) => QUALITY_TAGS.has(t.toLowerCase())) ? 10 : 0);

    let list = DATA.x_stream_items.filter((item) => {
      if (state.xSort === "curated" && !isCuratedItem(item)) return false;
      if (state.xTag && !item.tags.includes(state.xTag)) return false;
      if (!q) return true;
      return [item.name, item.ticker, item.official_handle, item.ca, item.core_thesis, ...item.handles.map((h) => `${h.name} ${h.id}`)]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });

    if (state.xSort === "curated") {
      list = [...list].sort((a, b) => curatedScore(b) - curatedScore(a));
    } else if (state.xSort === "hot") {
      list = [...list].sort((a, b) => b.mentions - a.mentions || b.score - a.score);
    } else {
      list = [...list].sort((a, b) => b.first_seen_sort - a.first_seen_sort);
    }

    const curatedBanner =
      state.xSort === "curated"
        ? `<div class="ledger-row" style="font-size:12.5px;color:var(--ink-secondary);background:var(--bg-elevated);">精选榜 · 自动过滤高风险与一波流土狗/短期 Mint，仅保留已核验官推、多位博主共振且具实质产品机制的中长线项目（共 ${list.length} 个）。</div>`
        : "";

    streamEl.innerHTML = list.length
      ? curatedBanner +
        list
            .map((item, idx) => {
              const isExpanded = !!state.expandedSlugs[item.slug];
              const rankBadge =
                state.xSort === "hot" || state.xSort === "curated"
                  ? `<span class="pill pill-accent num">#${idx + 1}</span>`
                  : "";
              const curatedPill =
                state.xSort === "curated"
                  ? `<span class="pill pill-safe">${esc(item.curated_reason || `官推核验 · ${item.authors} 位博主共振`)}</span>`
                  : "";
              const newBadge = item.is_new ? `<span class="pill pill-accent">NEW</span>` : "";
              const riskBadge = item.high_risk ? `<span class="pill pill-danger">${ICONS.warn} 高风险警示</span>` : "";
              const tickerBadge = item.ticker ? `<span class="pill num">${esc(item.ticker)}</span>` : "";
              const isXUrl = /(?:x\.com|twitter\.com)\//i.test(item.url || "");
              const xAuthBadge = item.verified_x
                ? isXUrl
                  ? `<a class="link-icon-btn" href="${esc(item.url)}" target="_blank" rel="noopener" title="官推 ${esc(item.official_handle)}" aria-label="官推 ${esc(item.official_handle)}">${ICONS.xLogo}</a>`
                  : `<a class="link-icon-btn" href="${esc(item.url)}" target="_blank" rel="noopener" title="官网 ${esc(item.official_handle)}" aria-label="官网 ${esc(item.official_handle)}">${ICONS.globe}</a>`
                : `<a class="link-icon-btn is-fallback" href="${esc(item.url)}" target="_blank" rel="noopener" title="暂无官推 · 点击去 X 搜索" aria-label="去 X 搜索">${ICONS.xLogo}</a>`;

              const caHtml = item.ca
                ? `<div class="ca-bar"><span style="color:var(--ink-muted);font-weight:600;">CA</span><code class="num">${esc(item.ca)}</code><button class="btn btn-sm btn-subtle" type="button" data-copy-ca="${esc(item.ca)}">${ICONS.copy} 复制</button></div>`
                : "";

              const tweetsHtml = item.tweets
                .map((tw) => {
                  const showEn = state.globalShowEn || !!state.tweetShowEn[tw.id];
                  const content = showEn && tw.text_en ? tw.text_en : tw.text_zh;
                  return `
                    <div class="tweet-quote">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;font-size:12.5px;color:var(--ink-muted);">
                        <span><strong style="color:var(--ink-primary);">${esc(tw.who_name)}</strong> ${esc(tw.who_id)} · <span class="num">${esc(tw.time)}</span></span>
                        <span style="display:flex;gap:10px;">
                          ${tw.text_en ? `<a href="#" data-toggle-tw="${esc(tw.id)}">${showEn ? "显示中文" : "查看英文原帖"}</a>` : ""}
                          <a href="${esc(tw.url)}" target="_blank" rel="noopener">原帖 ${ICONS.ext}</a>
                        </span>
                      </div>
                      <div>${esc(content)}</div>
                    </div>
                  `;
                })
                .join("");

              return `
                <article class="ledger-row ${item.high_risk ? "tint-danger" : ""}" id="xcard-${esc(item.slug)}">
                  <div class="x-card-head">
                    <div class="x-title-row">
                      ${rankBadge}
                      <h3 class="x-proj-title">${esc(item.name)}</h3>
                      ${curatedPill}${newBadge}${tickerBadge}${riskBadge}${xAuthBadge}
                    </div>
                    <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
                      <button class="btn btn-sm btn-subtle" type="button" data-open-drawer="${esc(item.slug)}">详情</button>
                      <span class="score-pill ${item.score >= 15 ? "warm" : ""} num">指数 <strong>${item.score}</strong></span>
                    </div>
                  </div>
                  <p class="x-thesis">${esc(item.core_thesis)}</p>
                  ${caHtml}
                  <div class="kol-list">
                    ${item.handles.map((h) => `<span class="kol-chip">${esc(h.name)} <span class="num" style="color:var(--ink-muted);">${esc(h.id)}</span></span>`).join("")}
                    ${item.tags.map((tg) => `<span class="pill ${tg === "high-risk" ? "pill-danger" : ""}">#${esc(tg)}</span>`).join("")}
                  </div>
                  <div class="x-foot-row">
                    <span class="num">${item.mentions} 次提及 · ${item.authors} 位博主 · 首见 ${esc(item.first_seen)} · 最近 ${esc(item.last_seen)}</span>
                    <button class="btn btn-sm btn-subtle" type="button" data-expand-slug="${esc(item.slug)}" aria-expanded="${isExpanded}">
                      ${isExpanded ? "收起提及脉络" : `展开提及脉络 (${item.timeline_logs.length + item.tweets.length})`}
                    </button>
                  </div>
                  <div class="expand-box ${isExpanded ? "open" : ""}">
                    <ul class="timeline-mini">${item.timeline_logs.map((lg) => `<li>${esc(lg)}</li>`).join("")}</ul>
                    ${tweetsHtml}
                  </div>
                </article>
              `;
            })
            .join("")
      : `<div class="ledger-row" style="color:var(--ink-muted);">${state.xSort === "curated" ? "当前暂无满足精选门槛的项目。" : "没有匹配当前搜索词或标签的项目。"}</div>`;

    document.getElementById("x-top-list").innerHTML = DATA.x_top_index.length
      ? DATA.x_top_index
          .map(
            (t) => `
              <li class="heat-item" data-jump-slug="${esc(t.slug)}">
                <div style="display:flex;align-items:center;gap:9px;min-width:0;">
                  <span class="num" style="width:24px;color:var(--ink-muted);font-size:12px;">#${t.rank}</span>
                  <div style="min-width:0;">
                    <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                      ${esc(t.name)} ${t.ticker ? `<span class="num" style="font-size:12px;color:var(--ink-muted);">${esc(t.ticker)}</span>` : ""}
                    </div>
                    <div style="font-size:12px;color:var(--ink-muted);">${esc(t.updated)} · ${t.verified_x ? "直达官推" : "X 搜索"}</div>
                  </div>
                </div>
                <strong class="num" style="color:${t.score >= 20 ? "var(--accent-ink)" : "var(--ink-primary)"};">${t.score}</strong>
              </li>
            `
          )
          .join("")
      : `<li class="ledger-row" style="color:var(--ink-muted);font-size:12.5px;">暂无排行</li>`;
  }

  /* ---------------- Partition 2: 大项目空投盘 (CryptoRank DropHunting style) ---------------- */
  function renderDropHunting() {
    const all = DATA.drophunting_projects || [];
    const active = all.filter((p) => !p.archived);
    const newCnt = active.filter((p) => p.is_new).length;
    const confCnt = active.filter((p) => p.status === "confirmed").length;
    const chkCnt = active.filter((p) => p.status === "check_ready").length;
    const zeroCnt = active.filter((p) => String(p.cost_text || "").includes("$0")).length;

    const kpiEl = document.getElementById("drop-kpi-strip");
    if (kpiEl) {
      kpiEl.innerHTML = `
        <div class="drop-kpi-card"><div class="drop-kpi-label">新任务 / 近期上新</div><div class="drop-kpi-val num">${newCnt}</div></div>
        <div class="drop-kpi-card"><div class="drop-kpi-label">奖励已确认</div><div class="drop-kpi-val num" style="color:var(--sig-safe);">${confCnt}</div></div>
        <div class="drop-kpi-card"><div class="drop-kpi-label">待查资格 / TGE 前夜</div><div class="drop-kpi-val num" style="color:var(--accent-ink);">${chkCnt}</div></div>
        <div class="drop-kpi-card"><div class="drop-kpi-label">零成本可撸 ($0)</div><div class="drop-kpi-val num">${zeroCnt}</div></div>
      `;
    }

    const q = state.query.trim().toLowerCase();
    const rows = all.filter((p) => {
      if (state.dropFilter === "archived") {
        if (!p.archived) return false;
      } else {
        if (p.archived) return false;
        if (state.dropFilter === "new" && !p.is_new) return false;
        if (state.dropFilter === "confirmed" && p.status !== "confirmed") return false;
        if (state.dropFilter === "potential" && p.status !== "potential") return false;
        if (state.dropFilter === "check_ready" && p.status !== "check_ready") return false;
        if (state.dropFilter === "zero_cost" && !String(p.cost_text || "").includes("$0")) return false;
      }
      if (!q) return true;
      return `${p.name} ${p.ticker || ""} ${p.one_liner} ${(p.investors || []).join(" ")} ${p.task_summary}`.toLowerCase().includes(q);
    });

    const stMap = {
      confirmed: { cls: "pill-safe", label: "已确认" },
      potential: { cls: "pill-warn", label: "潜力" },
      check_ready: { cls: "pill-accent", label: "待查资格" }
    };

    const tbody = document.getElementById("drop-tbody");
    if (!tbody) return;
    tbody.innerHTML = rows.length
      ? rows
          .map((p) => {
            const st = stMap[p.status] || { cls: "", label: p.status_label || "跟踪中" };
            const pct = Math.min(100, Math.round(((p.social_score || 500) / 1600) * 100));
            const invTags = (p.investors || [])
              .slice(0, 3)
              .map((inv) => `<span class="kol-chip" style="font-size:12px;">${esc(inv)}</span>`)
              .join("");
            const xBtn = p.x_url
              ? `<a class="link-icon-btn" href="${esc(p.x_url)}" target="_blank" rel="noopener" title="官推" aria-label="官推">${ICONS.xLogo}</a>`
              : "";
            const webBtn = p.url
              ? `<a class="link-icon-btn" href="${esc(p.url)}" target="_blank" rel="noopener" title="官网" aria-label="官网">${ICONS.globe}</a>`
              : "";
            return `
              <tr data-open-drop="${esc(p.id)}">
                <td style="min-width:170px;">
                  <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                    <strong style="font-size:14.5px;">${esc(p.name)}</strong>
                    ${p.ticker ? `<span class="num" style="font-size:12px;color:var(--ink-muted);">$${esc(p.ticker)}</span>` : ""}
                    ${p.is_new ? `<span class="pill pill-accent">新任务</span>` : ""}
                    ${xBtn}${webBtn}
                  </div>
                  <div style="font-size:12px;color:var(--ink-muted);margin-top:4px;max-width:260px;">${esc(p.one_liner)}</div>
                </td>
                <td style="min-width:175px;">
                  <div class="num" style="font-size:12.5px;color:var(--ink-secondary);">成本: <strong>${esc(p.cost_text || "待核实")}</strong> · 时间: ${esc(p.time_text || "--")}</div>
                  <div style="font-weight:600;margin-top:3px;">${esc(p.task_summary || "交互体验")}</div>
                  <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:5px;">
                    ${(p.task_tags || []).map((tg) => `<span class="pill">${esc(tg)}</span>`).join("")}
                  </div>
                </td>
                <td style="white-space:nowrap;">
                  <div><span class="pill ${p.archived ? "" : st.cls}">${p.archived ? `已上现货 (${(p.listed_exchanges || []).slice(0, 2).join("/")})` : esc(p.status_label || st.label)}</span></div>
                  <div class="num" style="font-size:12px;color:var(--ink-muted);margin-top:4px;">${esc(p.updated_date || "")}</div>
                </td>
                <td style="white-space:nowrap;">
                  <span class="pill">${esc(p.reward_type || "空投")}</span>
                </td>
                <td style="min-width:170px;">
                  <div class="num" style="font-weight:700;font-size:14px;">${esc(p.funding_display || "--")}</div>
                  <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:5px;">${invTags}</div>
                </td>
                <td class="hide-sm" style="white-space:nowrap;">
                  <div class="num" style="font-weight:700;">${p.social_score || 0}</div>
                  <div class="score-bar-wrap"><div class="score-bar-fill" style="width:${pct}%;"></div></div>
                  <button class="btn btn-sm btn-subtle" type="button" data-open-drop="${esc(p.id)}" style="margin-top:8px;">看交互教程</button>
                </td>
              </tr>
            `;
          })
          .join("")
      : `<tr><td colspan="6" style="text-align:center;color:var(--ink-muted);padding:24px;">当前筛选条件下暂无大项目。</td></tr>`;
  }

  /* ---------------- Partition 3: 持续追踪 (深度动向监控档案) ---------------- */
  function renderTracked() {
    const q = state.query.trim().toLowerCase();
    const list = (DATA.tracked_projects || []).filter((t) => {
      if (!q) return true;
      return `${t.name} ${t.domain || ""} ${t.web_update} ${t.points_vault} ${t.onchain_track} ${t.next_trigger}`.toLowerCase().includes(q);
    });

    const el = document.getElementById("tracked-list");
    if (el) {
      el.innerHTML = list.length
        ? list
            .map((t) => {
              const liveCtHtml =
                t.live_ct_hits && t.live_ct_hits.length
                  ? `<div style="margin-top:6px;display:flex;flex-wrap:wrap;gap:6px;">` +
                    t.live_ct_hits
                      .map(
                        (c) =>
                          `<a class="pill pill-accent" href="${esc(c.url)}" target="_blank" rel="noopener">实时证书：${esc(c.host)} ${ICONS.ext}</a>`
                      )
                      .join("") +
                    `</div>`
                  : "";
              return `
                <article class="ledger-row">
                  <div class="window-top">
                    <div class="window-name-group">
                      <h4 class="window-title">${esc(t.name)}</h4>
                      <span class="pill pill-accent">${esc(t.tier || "重点追踪")}</span>
                      <a class="link-icon-btn" href="${esc(t.x_url || "#")}" target="_blank" rel="noopener" title="官推">${ICONS.xLogo}</a>
                      <a class="link-icon-btn" href="${esc(t.entry_url || "#")}" target="_blank" rel="noopener" title="官网 ${esc(t.domain || "")}">${ICONS.globe}</a>
                    </div>
                    <span class="num" style="font-size:12px;color:var(--ink-muted);">主域 ${esc(t.domain || "--")}</span>
                  </div>
                  <div class="track-4grid">
                    <div class="track-dim">
                      <div class="track-dim-label">网页版 / 子域名动向</div>
                      <div>${esc(t.web_update)}</div>
                      ${liveCtHtml}
                    </div>
                    <div class="track-dim">
                      <div class="track-dim-label">积分与金库系统</div>
                      <div>${esc(t.points_vault)}</div>
                    </div>
                    <div class="track-dim">
                      <div class="track-dim-label">链上合约与资金追踪</div>
                      <div>${esc(t.onchain_track)}</div>
                    </div>
                    <div class="track-dim" style="border-color:var(--accent-border);">
                      <div class="track-dim-label" style="color:var(--accent-ink);">下次唤醒条件（什么时候动手）</div>
                      <div>${esc(t.next_trigger)}</div>
                    </div>
                  </div>
                </article>
              `;
            })
            .join("")
        : `<div class="ledger-row" style="color:var(--ink-muted);">暂无持续追踪项目。</div>`;
    }

    const mb = DATA.morning_brief;
    document.getElementById("brief-date-pill").textContent = mb.date;
    document.getElementById("top3-list").innerHTML = mb.top3_focus.length
      ? mb.top3_focus
          .map(
            (item, idx) => `
              <div class="focus-row" data-open-drawer="${esc(item.slug || "")}">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
                  <strong style="font-size:14px;">#${idx + 1} ${esc(item.name)} <span style="font-weight:500;font-size:12px;color:var(--accent-ink);margin-left:5px;">${esc(item.archetype || "")}</span></strong>
                </div>
                <div style="font-size:13px;color:var(--ink-secondary);">${esc(item.focus_question)}</div>
              </div>
            `
          )
          .join("")
      : `<div class="ledger-row" style="color:var(--ink-muted);">等待云端生成推荐。</div>`;
    document.getElementById("overnight-list").innerHTML = mb.overnight_changes.map((l) => `<li>${esc(l)}</li>`).join("");
  }

  function renderDiscoveryHub() {
    const channels = DATA.discovery_channels || [];
    const shortNames = { github_prs: "GitHub PR 抢跑", ct_subdomains: "CT 子域名证书", onchain_vaults: "无币新协议/金库", topic_sprints: "热点专题快反" };
    document.getElementById("disc-channel-tabs").innerHTML =
      `<button class="seg-btn ${state.discChannel === "all" ? "active" : ""}" type="button" data-disc-ch="all">四舱同屏 (2×2)</button>` +
      channels
        .map(
          (ch) => `<button class="seg-btn ${state.discChannel === ch.channel_id ? "active" : ""}" type="button" data-disc-ch="${esc(ch.channel_id)}">${esc(shortNames[ch.channel_id] || ch.name)} <span class="num" style="opacity:0.75;">(${(ch.items || []).length})</span></button>`
        )
        .join("");

    const visible = state.discChannel === "all" ? channels : channels.filter((c) => c.channel_id === state.discChannel);
    const gridEl = document.getElementById("discovery-grid");
    gridEl.classList.toggle("single-focus", state.discChannel !== "all");
    gridEl.innerHTML = visible
      .map((ch) => {
        const isTopic = ch.channel_id === "topic_sprints";
        const topicForm = isTopic
          ? `
            <div class="ledger-row" style="background:var(--bg-elevated);">
              <form id="public-sprint-form" style="display:flex;flex-wrap:wrap;gap:6px;">
                <input type="text" id="public-sprint-input" class="search-box" style="padding-left:10px;flex:1;min-width:160px;" placeholder="输入突发热点词（如 抗量子、AI Agent、预测市场）" required />
                <button type="submit" class="btn btn-sm btn-primary">生成 X 搜捕公式</button>
              </form>
            </div>
          `
          : "";
        return `
          <article class="channel-panel">
            <div class="channel-head">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:3px;">
                <strong style="font-size:14.5px;">${esc(ch.name)}</strong>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span class="pill pill-accent">${esc(ch.status)}</span>
                  ${state.discChannel === "all" ? `<button class="btn btn-sm btn-subtle" type="button" data-disc-ch="${esc(ch.channel_id)}" style="padding:3px 9px;font-size:12px;">全屏看</button>` : `<button class="btn btn-sm btn-subtle" type="button" data-disc-ch="all" style="padding:3px 9px;font-size:12px;">返回四舱</button>`}
                </div>
              </div>
              <div style="font-size:12.5px;color:var(--ink-secondary);">${esc(ch.lead_advantage)}</div>
            </div>
            <div class="channel-body">
              ${topicForm}
              ${
                ch.items && ch.items.length
                  ? ch.items
                      .map((it) => {
                        const tagCls = String(it.tag || "").includes("★★★")
                          ? "pill-accent"
                          : String(it.tag || "").includes("★★")
                            ? "pill-safe"
                            : "";
                        const copyBtn = isTopic
                          ? `<button class="btn btn-sm btn-subtle" type="button" data-copy-ca="${esc(it.detail)}">${ICONS.copy} 复制公式</button>`
                          : "";
                        return `
                          <div class="ledger-row">
                            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:3px;">
                              <span class="pill ${tagCls}">${esc(it.tag)}</span>
                              <span class="num" style="font-size:12px;color:var(--ink-muted);">${esc(it.source)} · ${esc(it.time)}</span>
                            </div>
                            <div style="font-weight:600;margin-bottom:3px;font-size:13.5px;">${it.url ? `<a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.title)} ${ICONS.ext}</a>` : esc(it.title)}</div>
                            <div style="font-size:12.5px;color:var(--ink-secondary);display:flex;justify-content:space-between;align-items:flex-end;gap:10px;">
                              <span class="disc-detail">${esc(it.detail)}</span>
                              ${copyBtn}
                            </div>
                          </div>
                        `;
                      })
                      .join("")
                  : `<div class="ledger-row" style="color:var(--ink-muted);font-size:13px;">云端自动采集每 30 分钟刷新一次，等待首次运行。</div>`
              }
            </div>
          </article>
        `;
      })
      .join("");
  }

  function openDrawer(slug) {
    const it = DATA.x_stream_items.find((x) => x.slug === slug);
    if (!it) return;
    state.drawerSlug = slug;
    document.getElementById("drawer-body").innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:12px;">
        <div>
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
            <h2 style="margin:0;font-size:19px;">${esc(it.name)}</h2>
            ${it.ticker ? `<span class="pill num">${esc(it.ticker)}</span>` : ""}
            <span class="pill pill-accent num">热度指数 ${it.score}</span>
          </div>
        </div>
        <button class="btn btn-sm" type="button" id="btn-close-drawer">关闭</button>
      </div>
      <p style="margin:0 0 14px;color:var(--ink-primary);line-height:1.65;">${esc(it.core_thesis)}</p>
      <div style="display:flex;flex-wrap:wrap;gap:12px;font-size:12.5px;color:var(--ink-muted);margin-bottom:16px;">
        <span>官方入口：<a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.official_handle)} ${ICONS.ext}</a></span>
        <span>首见：${esc(it.first_seen)}</span>
        <span>提及：${it.mentions} 次 / ${it.authors} 位博主</span>
      </div>
      <h3 class="sec-heading" style="margin-top:0;"><span>提及脉络与原帖</span></h3>
      <div class="ledger-frame">
        ${
          it.tweets.length
            ? it.tweets
                .map(
                  (tw) => `
                    <div class="ledger-row">
                      <div style="display:flex;justify-content:space-between;font-size:12.5px;color:var(--ink-muted);margin-bottom:5px;">
                        <span><strong style="color:var(--ink-primary);">${esc(tw.who_name)}</strong> ${esc(tw.who_id)}</span>
                        <a href="${esc(tw.url)}" target="_blank" rel="noopener">原帖 ${ICONS.ext}</a>
                      </div>
                      <div style="font-size:13.5px;">${esc(tw.text_zh || tw.text_en)}</div>
                    </div>
                  `
                )
                .join("")
            : `<div class="ledger-row" style="color:var(--ink-muted);">暂无原帖摘录。</div>`
        }
      </div>
    `;
    document.getElementById("overlay-scrim").classList.add("open");
    document.getElementById("evidence-drawer").classList.add("open");
  }

  function openDropDrawer(dropId) {
    const p = (DATA.drophunting_projects || []).find((x) => x.id === dropId);
    if (!p) return;
    document.getElementById("drawer-body").innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:12px;">
        <div>
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
            <h2 style="margin:0;font-size:19px;">${esc(p.name)}</h2>
            ${p.ticker ? `<span class="pill num">$${esc(p.ticker)}</span>` : ""}
            <span class="pill pill-safe">${esc(p.status_label || "跟踪中")}</span>
            <span class="pill">${esc(p.reward_type || "空投")}</span>
          </div>
        </div>
        <button class="btn btn-sm" type="button" id="btn-close-drawer">关闭</button>
      </div>
      <p style="margin:0 0 14px;color:var(--ink-primary);line-height:1.65;">${esc(p.one_liner)}</p>
      <div class="evidence-matrix">
        <div class="ev-box"><div class="ev-label">预估资金成本</div><div class="ev-val num"><strong>${esc(p.cost_text || "待核实")}</strong></div></div>
        <div class="ev-box"><div class="ev-label">预计耗时</div><div class="ev-val num">${esc(p.time_text || "--")}</div></div>
        <div class="ev-box"><div class="ev-label">融资规模</div><div class="ev-val num"><strong>${esc(p.funding_display || "--")}</strong></div></div>
        <div class="ev-box"><div class="ev-label">投资机构 / 背书</div><div class="ev-val">${esc((p.investors || []).join(" · ") || "待核实")}</div></div>
      </div>
      <div style="display:flex;gap:8px;margin-bottom:18px;">
        ${p.url ? `<a class="btn btn-sm btn-primary" href="${esc(p.url)}" target="_blank" rel="noopener">直达官网入口 ${ICONS.ext}</a>` : ""}
        ${p.x_url ? `<a class="btn btn-sm btn-subtle" href="${esc(p.x_url)}" target="_blank" rel="noopener">查看官推 ${ICONS.ext}</a>` : ""}
      </div>
      <h3 class="sec-heading" style="margin-top:0;"><span>保姆级交互步骤</span></h3>
      <div class="ledger-frame" style="margin-bottom:16px;">
        <ol class="bullet-list" style="list-style:decimal;">
          ${(p.tutorial_steps || []).map((st) => `<li>${esc(st)}</li>`).join("")}
        </ol>
      </div>
      ${p.risk_note ? `<div class="ledger-frame" style="padding:12px 14px;border-color:var(--sig-warn-border);background:var(--sig-warn-bg);font-size:13px;"><strong>风险提示：</strong>${esc(p.risk_note)}</div>` : ""}
    `;
    document.getElementById("overlay-scrim").classList.add("open");
    document.getElementById("evidence-drawer").classList.add("open");
  }

  function closeOverlays() {
    state.drawerSlug = null;
    document.getElementById("overlay-scrim").classList.remove("open");
    document.getElementById("evidence-drawer").classList.remove("open");
    document.getElementById("left-rail").classList.remove("mobile-open");
  }

  function openDigest(kind) {
    const mb = DATA.morning_brief;
    document.getElementById("digest-title").textContent = `${kind === "evening" ? "每日晚报" : "每日晨报"} · ${mb.date}`;
    document.getElementById("digest-body").innerHTML =
      `<h3 class="sec-heading" style="margin:12px 18px 8px;"><span>核心动态汇总</span></h3>` +
      `<div class="ledger-frame" style="margin:0 12px;"><ul class="bullet-list">${mb.overnight_changes.map((l) => `<li>${esc(l)}</li>`).join("")}</ul></div>` +
      `<h3 class="sec-heading" style="margin:18px 18px 8px;"><span>AI 推荐深研 Top 3</span></h3>` +
      `<div class="ledger-frame" style="margin:0 12px 16px;">${mb.top3_focus.map((item, idx) => `<div class="ledger-row"><strong>#${idx + 1} ${esc(item.name)}</strong><div style="font-size:12.5px;color:var(--ink-secondary);margin-top:4px;">${esc(item.focus_question)}</div></div>`).join("")}</div>`;
    document.getElementById("digest-scrim").classList.add("open");
  }

  function switchPartition(part) {
    state.partition = part;
    document.querySelectorAll("#partition-nav .nav-item").forEach((b) => b.classList.toggle("active", b.dataset.part === part));
    ["x_radar", "drophunting", "action_brief", "discovery_hub"].forEach((id) => {
      const sec = document.getElementById(`part-${id}`);
      if (sec) sec.style.display = id === part ? "block" : "none";
    });
    document.getElementById("left-rail").classList.remove("mobile-open");
  }

  function renderAll() {
    updateBadges();
    renderXRadar();
    renderDropHunting();
    renderTracked();
    renderDiscoveryHub();
  }

  async function loadFeed(manual) {
    const lbl = document.getElementById("refresh-label");
    if (manual && lbl) lbl.textContent = "刷新中…";
    try {
      const ts = Date.now();
      const [feedResp, discResp, dropResp, trackResp] = await Promise.all([
        fetch(`${FEED_URL}?t=${ts}`, { cache: "no-store" }),
        fetch(`${DISCOVERY_REMOTE_URL}?t=${ts}`, { cache: "no-store" })
          .then((r) => (r.ok ? r : fetch(`${DISCOVERY_LOCAL_URL}?t=${ts}`, { cache: "no-store" })))
          .catch(() => fetch(`${DISCOVERY_LOCAL_URL}?t=${ts}`, { cache: "no-store" }).catch(() => null)),
        fetch(`${DROP_URL}?t=${ts}`, { cache: "no-store" }).catch(() => null),
        fetch(`${TRACK_URL}?t=${ts}`, { cache: "no-store" }).catch(() => null)
      ]);
      if (!feedResp.ok) throw new Error(`HTTP ${feedResp.status}`);
      const raw = await feedResp.json();
      const discRaw = discResp && discResp.ok ? await discResp.json().catch(() => null) : null;
      const dropRaw = dropResp && dropResp.ok ? await dropResp.json().catch(() => null) : null;
      const trackRaw = trackResp && trackResp.ok ? await trackResp.json().catch(() => null) : null;
      DATA = normalizeFeed(raw, discRaw, dropRaw, trackRaw);
      renderAll();
      if (manual && lbl) lbl.textContent = "已更新";
    } catch (err) {
      DATA.meta.health_ok = false;
      DATA.meta.health_text = "等待云端 Muse 输出 radar_feed.json";
      updateBadges();
      if (manual && lbl) lbl.textContent = "刷新失败";
    } finally {
      if (manual && lbl) setTimeout(() => { lbl.textContent = "刷新数据"; }, 1400);
    }
  }

  document.addEventListener("click", (e) => {
    const navBtn = e.target.closest("#partition-nav .nav-item");
    if (navBtn) return switchPartition(navBtn.dataset.part);
    if (e.target.closest("#btn-mobile-nav")) return document.getElementById("left-rail").classList.toggle("mobile-open");
    if (e.target.closest("#btn-refresh-feed")) return loadFeed(true);
    if (e.target.closest("#btn-morning-brief")) return openDigest("morning");
    if (e.target.closest("#btn-evening-brief")) return openDigest("evening");
    if (e.target.closest("#btn-close-digest") || e.target.id === "digest-scrim") return document.getElementById("digest-scrim").classList.remove("open");

    const themeBtn = e.target.closest("[data-theme-btn]");
    if (themeBtn) {
      state.theme = themeBtn.dataset.themeBtn;
      savePrefs();
      return applyTheme();
    }

    const tagPopover = document.getElementById("tag-popover");
    const tagToggleBtn = document.getElementById("btn-toggle-tags");
    if (e.target.closest("#btn-toggle-tags")) {
      const next = !tagPopover.classList.contains("open");
      tagPopover.classList.toggle("open", next);
      tagToggleBtn.setAttribute("aria-expanded", String(next));
      return;
    }
    if (e.target.id === "btn-close-tags") return tagPopover.classList.remove("open");
    if (e.target.id === "btn-clear-tag" || e.target.id === "btn-inline-clear-tag") {
      state.xTag = null;
      tagPopover.classList.remove("open");
      return renderXRadar();
    }
    const pickTag = e.target.closest("[data-pick-tag]");
    if (pickTag) {
      state.xTag = state.xTag === pickTag.dataset.pickTag ? null : pickTag.dataset.pickTag;
      tagPopover.classList.remove("open");
      return renderXRadar();
    }
    if (tagPopover.classList.contains("open") && !e.target.closest("#tag-popover")) tagPopover.classList.remove("open");

    const sortBtn = e.target.closest("[data-x-sort]");
    if (sortBtn) {
      state.xSort = sortBtn.dataset.xSort;
      document.querySelectorAll("[data-x-sort]").forEach((b) => b.classList.toggle("active", b === sortBtn));
      return renderXRadar();
    }
    const paneBtn = e.target.closest("[data-x-pane]");
    if (paneBtn) {
      state.xMobilePane = paneBtn.dataset.xPane;
      document.querySelectorAll("[data-x-pane]").forEach((b) => b.classList.toggle("active", b === paneBtn));
      document.getElementById("x-stream-list").classList.toggle("mobile-hidden", state.xMobilePane !== "stream");
      document.getElementById("x-heat-rail").classList.toggle("mobile-hidden", state.xMobilePane !== "top");
      return;
    }
    if (e.target.id === "btn-translate-all") {
      state.globalShowEn = !state.globalShowEn;
      return renderXRadar();
    }
    const twToggle = e.target.closest("[data-toggle-tw]");
    if (twToggle) {
      e.preventDefault();
      state.tweetShowEn[twToggle.dataset.toggleTw] = !state.tweetShowEn[twToggle.dataset.toggleTw];
      return renderXRadar();
    }
    const expBtn = e.target.closest("[data-expand-slug]");
    if (expBtn) {
      state.expandedSlugs[expBtn.dataset.expandSlug] = !state.expandedSlugs[expBtn.dataset.expandSlug];
      return renderXRadar();
    }
    const copyBtn = e.target.closest("[data-copy-ca]");
    if (copyBtn) {
      if (navigator.clipboard) navigator.clipboard.writeText(copyBtn.dataset.copyCa).catch(() => {});
      copyBtn.innerHTML = `${ICONS.check} 已复制`;
      setTimeout(() => { copyBtn.innerHTML = `${ICONS.copy} 复制`; }, 1400);
      return;
    }
    const jumpEl = e.target.closest("[data-jump-slug]");
    if (jumpEl) {
      switchPartition("x_radar");
      state.xSort = "new";
      document.querySelectorAll("[data-x-sort]").forEach((b) => b.classList.toggle("active", b.dataset.xSort === "new"));
      state.xTag = null;
      renderXRadar();
      const card = document.getElementById(`xcard-${jumpEl.dataset.jumpSlug}`);
      if (card) {
        card.scrollIntoView({ behavior: "smooth", block: "center" });
        card.classList.add("flash-highlight");
        setTimeout(() => card.classList.remove("flash-highlight"), 1600);
      }
      return;
    }
    const dfBtn = e.target.closest("[data-df]");
    if (dfBtn) {
      state.dropFilter = dfBtn.dataset.df;
      document.querySelectorAll("[data-df]").forEach((b) => b.classList.toggle("active", b === dfBtn));
      return renderDropHunting();
    }
    const openDrop = e.target.closest("[data-open-drop]");
    if (openDrop && !e.target.closest("a")) return openDropDrawer(openDrop.dataset.openDrop);
    const discBtn = e.target.closest("[data-disc-ch]");
    if (discBtn) {
      state.discChannel = discBtn.dataset.discCh;
      return renderDiscoveryHub();
    }
    const drwBtn = e.target.closest("[data-open-drawer]");
    if (drwBtn && !e.target.closest("a")) return openDrawer(drwBtn.dataset.openDrawer);
    if (e.target.id === "btn-close-drawer" || e.target.id === "overlay-scrim") return closeOverlays();
  });

  document.addEventListener("submit", (e) => {
    if (e.target && e.target.id === "public-sprint-form") {
      e.preventDefault();
      const inp = document.getElementById("public-sprint-input");
      const topic = (inp ? inp.value : "").trim();
      if (!topic) return;
      const kwMap = {
        抗量子: ['"post-quantum"', '"WOTS+"', '"qubit"'],
        量子: ['"post-quantum"', '"WOTS+"', '"qubit"'],
        币安: ['"Binance Agent"', '"Binance ID"', '"BSC"'],
        预测: ['"prediction market"', '"polymarket"', '"kalshi"'],
        隐私: ['"privacy"', '"FHE"', '"confidential"'],
        AI: ['"AI agent"', '"llms.txt"', '"x402"'],
        游戏: ['"onchain game"', '"commit-reveal"']
      };
      let terms = [];
      Object.keys(kwMap).forEach((k) => {
        if (topic.includes(k)) terms = terms.concat(kwMap[k]);
      });
      if (!terms.length) terms = [`"${topic}"`];
      const qStr = `(${[...new Set(terms)].slice(0, 4).join(" OR ")}) ("mint" OR "live" OR "testnet" OR "llms.txt" OR "0x") filter:links -filter:retweets -"giveaway"`;
      const ch = (DATA.discovery_channels || []).find((c) => c.channel_id === "topic_sprints");
      if (ch) {
        ch.items = ch.items || [];
        ch.items.unshift({
          tag: "★★★ 刚生成公式",
          title: `专题：${topic}（点链接直达 X 最新原帖）`,
          source: "Topic Sprint",
          time: "刚刚",
          detail: qStr,
          url: `https://x.com/search?q=${encodeURIComponent(qStr)}&f=live`
        });
        renderDiscoveryHub();
      }
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      document.getElementById("tag-popover").classList.remove("open");
      document.getElementById("digest-scrim").classList.remove("open");
      closeOverlays();
    }
  });

  document.getElementById("global-search").addEventListener("input", (e) => {
    state.query = e.target.value;
    renderXRadar();
    renderDropHunting();
    renderTracked();
  });

  applyTheme();
  loadFeed(false);
  setInterval(() => loadFeed(false), REFRESH_MS);
})();

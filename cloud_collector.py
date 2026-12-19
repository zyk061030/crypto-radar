#!/usr/bin/env python3
"""Zero-dependency Cloud Collector for Needlepoint ('针尖') Public Site.

Runs on GitHub Actions (free, every 30 min) or cloud Linux cron.
Generates `discovery_feed.json` alongside Muse's `radar_feed.json` without any conflict:
1. GitHub Upstream Adapter PRs (DefiLlama adapters + ChainList) with noise filter & Chinese ratings.
2. DeFiLlama Untokenized New Protocols (last 14 days) with Chinese category & rating.
3. crt.sh Certificate Transparency Subdomains (watched protocol domains) with dev-pipe filter.
4. Major-6 Exchange Spot Listing Gate (Binance, Coinbase, Upbit, OKX, Bybit, Bitget).
"""

from __future__ import annotations

import datetime as dt
import gzip
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

UA = "Mozilla/5.0 (X11; Linux x86_64) NeedlepointRadar/1.0"
TZ_BJ = dt.timezone(dt.timedelta(hours=8))

WATCHED_CT_DOMAINS = [
    "axis.to",
    "kinetiq.xyz",
    "variational.io",
    "42.space",
    "paradex.trade",
    "polaris.finance",
    "cashmere.exchange",
]

CT_KEYWORDS = (
    "claim", "airdrop", "checker", "points", "vault", "gigavault",
    "mint", "launch", "app", "beta", "testnet", "faucet", "bridge", "privy", "stake", "elysium",
)
CT_NOISE_TOKENS = (
    "api.", "ws-", "ws.", "status.", "redis.", "nightly.", "staging.",
    "dev.", "internal.", "cdn.", "static.", "docs.", "mail.", "rpc.", "explorer.", "metrics.", "grafana.",
)

GH_NOISE_PATTERNS = (
    re.compile(r"^\s*(\[fix\]|fix[\s:(]|chore[\s:(]|refactor[\s:(]|typo|bump\b|disable\b|remove\b|revert\b)", re.IGNORECASE),
)

DEFILLAMA_CAT_ZH = {
    "Trading App": ("交易终端", True),
    "DEX Aggregator": ("DEX 换币聚合器", True),
    "Launchpad": ("打新发射台", True),
    "Dexs": ("去中心化交易所", False),
    "Interface": ("链上交互/跟单前端", True),
    "Lending": ("借贷协议", False),
    "Yield": ("收益金库", False),
    "Yield Aggregator": ("收益聚合器", False),
    "Derivatives": ("链上衍生品/永续", False),
    "Bridge": ("跨链桥", False),
    "Prediction Market": ("预测市场", False),
    "Liquid Staking": ("流动性质押", False),
    "Restaking": ("再质押协议", False),
    "CDP": ("稳定币铸造协议", False),
    "RWA": ("现实资产上链", False),
}

SPOT_ENDPOINTS = {
    "Binance": "https://api.binance.com/api/v3/exchangeInfo?permissions=SPOT",
    "Coinbase": "https://api.exchange.coinbase.com/products",
    "Upbit": "https://api.upbit.com/v1/market/all",
    "OKX": "https://www.okx.com/api/v5/public/instruments?instType=SPOT",
    "Bybit": "https://api.bybit.com/v5/market/instruments-info?category=spot",
    "Bitget": "https://api.bitget.com/api/v2/spot/public/symbols",
}


def _http_get_json(url: str, timeout: float = 15.0) -> Any:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": UA, "Accept": "application/json", "Accept-Encoding": "gzip, identity"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read()
        if resp.headers.get("Content-Encoding", "").lower() == "gzip" or raw[:2] == b"\x1f\x8b":
            raw = gzip.decompress(raw)
        return json.loads(raw.decode("utf-8", errors="replace"))


def _parse_iso_to_ms(iso_str: str | None) -> int | None:
    if not iso_str:
        return None
    s = str(iso_str).strip()
    try:
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        return int(dt.datetime.fromisoformat(s).timestamp() * 1000)
    except ValueError:
        return None


def _fmt_bj(ts_ms: int) -> str:
    return dt.datetime.fromtimestamp(ts_ms / 1000.0, tz=TZ_BJ).strftime("%m/%d %H:%M")


def fetch_github_prs() -> list[dict[str, Any]]:
    repos = [
        "DefiLlama/defillama-adapters",
        "DefiLlama/dimension-adapters",
        "ethereum-lists/chains",
    ]
    items: list[dict[str, Any]] = []
    for repo in repos:
        url = f"https://api.github.com/repos/{repo}/pulls?state=open&sort=created&direction=desc&per_page=15"
        try:
            prs = _http_get_json(url, timeout=12.0)
        except Exception:
            continue
        if not isinstance(prs, list):
            continue
        kept = 0
        for pr in prs:
            t_clean = (pr.get("title") or "").strip()
            if not t_clean or any(p.search(t_clean) for p in GH_NOISE_PATTERNS):
                continue
            low = t_clean.lower()
            body_clean = re.sub(r"(#{1,6}\s*|\|[-:\s|]+\|)", " ", pr.get("body") or "")
            body_clean = re.sub(r"\s+", " ", body_clean).strip()
            m_usd = re.search(r"(~?\$[\d,.]+\s*[kKmMbB]?)", body_clean)
            usd_note = f"（文中提及规模约 {m_usd.group(1)}）" if m_usd else ""

            if repo == "ethereum-lists/chains":
                tag = "★★★ 新链/新L2抢跑"
                zh_title = f"PR #{pr.get('number')} · 新链注册申请：{t_clean}"
                detail = f"开发者向 ChainList 提交新链配置，通常比测试网/主网公测早 1–3 天。{usd_note}"
            elif re.match(r"^(add|feat(\([^)]+\))?:?\s*add|new\s+protocol)\b", low) and not any(
                w in low for w in ("vaults to", "to fees", "count ", "update ", "missing ")
            ):
                tag = "★★★ 全新项目抢跑"
                zh_title = f"PR #{pr.get('number')} · 全新项目申请上榜：{t_clean}"
                detail = f"新协议首次申请入驻 DeFiLlama（官网榜单还搜不到），比正式上榜早 1–3 天。{usd_note}"
            elif any(w in low for w in ("vault", "pool", "xlayer", "x layer", "base", "hyper", "arbitrum", "solana")):
                tag = "★★ 新金库/新链扩张"
                zh_title = f"PR #{pr.get('number')} · 协议新开金库/新链：{t_clean}"
                detail = f"已有协议新增存钱金库或部署到新公链{usd_note}，可留意新池子早期收益或激励。"
            else:
                tag = "★ 协议数据新增"
                zh_title = f"PR #{pr.get('number')} · 协议统计新增：{t_clean}"
                detail = f"DeFiLlama 适配器新增统计项{usd_note}，可顺手查看是否处于早期未发币阶段。"

            created_ms = _parse_iso_to_ms(pr.get("created_at")) or int(time.time() * 1000)
            items.append({
                "tag": tag,
                "title": zh_title,
                "source": repo,
                "time": _fmt_bj(created_ms),
                "ts_ms": created_ms,
                "detail": detail,
                "url": pr.get("html_url") or "",
            })
            kept += 1
            if kept >= 6:
                break
    items.sort(key=lambda x: x["ts_ms"], reverse=True)
    return items[:16]


def fetch_defillama_untokenized() -> list[dict[str, Any]]:
    try:
        protocols = _http_get_json("https://api.llama.fi/protocols", timeout=18.0)
    except Exception:
        return []
    cutoff_sec = int(time.time()) - 14 * 86400
    candidates = [
        p for p in protocols
        if isinstance(p, dict)
        and (p.get("symbol") in (None, "", "-"))
        and int(p.get("listedAt") or 0) >= cutoff_sec
    ]
    candidates.sort(key=lambda x: int(x.get("listedAt") or 0), reverse=True)

    hot_cats = {"Prediction Market", "Derivatives", "Perpetuals", "Yield", "Restaking", "Launchpad", "Trading App", "Interface", "Bridge"}
    items: list[dict[str, Any]] = []
    for p in candidates[:15]:
        slug = p.get("slug") or p.get("name", "")
        tvl = float(p.get("tvl") or 0.0)
        chains = " / ".join((p.get("chains") or [])[:3]) or "多链"
        cat_en = p.get("category") or "DeFi"
        cat_zh, is_pass_through = DEFILLAMA_CAT_ZH.get(cat_en, (cat_en, False))
        listed_ms = int(p.get("listedAt") or time.time()) * 1000

        if tvl >= 1_000_000:
            rating = "★★★ 资金已进场·未发币"
            tvl_note = f"当前锁仓 ${tvl:,.0f}，已有真实大资金进场且尚未发币，优先研究。"
        elif cat_en in hot_cats:
            rating = "★★ 热门无币赛道"
            tvl_note = (
                f"属于过路型{cat_zh}（不锁仓，TVL 显示 $0 属正常），重点看官网交互与官推热度。"
                if (is_pass_through and tvl < 1000)
                else f"当前锁仓 ${tvl:,.0f}，处于热门赛道且尚未发币，可顺手埋伏早期交互。"
            )
        else:
            rating = "★ 极早期无币新面孔"
            tvl_note = f"当前锁仓 ${tvl:,.0f}，刚收录不久的早期项目，可先观察官推与背景。"

        items.append({
            "slug": slug,
            "name": p.get("name") or slug,
            "tag": rating,
            "title": f"{p.get('name')}（{cat_zh}）",
            "source": "DeFiLlama Open API",
            "time": _fmt_bj(listed_ms),
            "ts_ms": listed_ms,
            "chains": chains,
            "tvl_usd": tvl,
            "detail": f"赛道：{cat_zh}（{cat_en}）· 所在链：{chains}。{tvl_note}",
            "url": p.get("url") or f"https://defillama.com/protocol/{slug}",
        })
    return items


def fetch_ct_subdomains() -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    seen_hosts: set[str] = set()
    for dom in WATCHED_CT_DOMAINS:
        url = f"https://crt.sh/?q=%.{urllib.parse.quote(dom)}&output=json"
        try:
            entries = _http_get_json(url, timeout=12.0)
        except Exception:
            continue
        if not isinstance(entries, list):
            continue
        for ent in entries[:60]:
            issued_ms = _parse_iso_to_ms(ent.get("entry_timestamp")) or _parse_iso_to_ms(ent.get("not_before")) or int(time.time() * 1000)
            for host in str(ent.get("name_value") or "").splitlines():
                h = host.strip().lower().lstrip("*.")
                if not h or h == dom or h in seen_hosts:
                    continue
                if any(tok in h for tok in CT_NOISE_TOKENS):
                    continue
                if not any(kw in h for kw in CT_KEYWORDS):
                    continue
                seen_hosts.add(h)

                if any(k in h for k in ("claim", "airdrop", "checker")):
                    tag = "★★★ 领币/空投入口"
                    zh_title = f"{h}（疑似空投/资格查询页）"
                    detail = f"母项目 {dom} 签发领币或资格查询相关子域名证书，大概率即将官宣空投或查资格。"
                elif any(k in h for k in ("vault", "gigavault", "stake")):
                    tag = "★★★ 新金库/存钱收益"
                    zh_title = f"{h}（新金库/质押收益页）"
                    detail = f"母项目 {dom} 新开独立存钱/金库子域名，往往伴随早期额度（Cap）或额外积分加成。"
                elif any(k in h for k in ("mint", "launch")):
                    tag = "★★★ 新铸造/打新入口"
                    zh_title = f"{h}（Mint / 打新入口）"
                    detail = f"母项目 {dom} 新开铸造或打新子域名，可能对应早期 NFT 或新资产首发窗口。"
                elif "points" in h:
                    tag = "★★ 积分系统入口"
                    zh_title = f"{h}（积分活动页面）"
                    detail = f"母项目 {dom} 正在准备积分页面，通常意味着即将开启刷分/早期激励活动。"
                elif any(k in h for k in ("app-candidate", "beta", "app.", "privy")):
                    tag = "★★ 新版产品/预发布"
                    zh_title = f"{h}（新版主网或一键登录页）"
                    detail = f"母项目 {dom} 签发正式版预发布或免钱包登录子域名，说明大版本上线就在眼前。"
                else:
                    tag = "★ 测试网/跨链入口"
                    zh_title = f"{h}（测试网/领水/跨链页）"
                    detail = f"母项目 {dom} 签发测试网或跨链桥子域名，可低成本参与早期交互留痕。"

                items.append({
                    "domain": dom,
                    "host": h,
                    "tag": tag,
                    "title": zh_title,
                    "source": "crt.sh CT Logs",
                    "time": _fmt_bj(issued_ms),
                    "ts_ms": issued_ms,
                    "detail": detail,
                    "url": f"https://{h}",
                })
    items.sort(key=lambda x: x["ts_ms"], reverse=True)
    return items[:16]


def fetch_major6_spot_gate() -> dict[str, Any]:
    """Fetch live spot base symbols across Binance, Coinbase, Upbit, OKX, Bybit, Bitget."""
    parsers = {
        "Binance": lambda d: [s["baseAsset"].upper() for s in d.get("symbols", []) if s.get("status") == "TRADING"],
        "Coinbase": lambda d: [p["base_currency"].upper() for p in d if isinstance(p, dict) and p.get("status") == "online" and not p.get("trading_disabled")],
        "Upbit": lambda d: [m["market"].split("-")[1].upper() for m in d if isinstance(m, dict) and "-" in m.get("market", "")],
        "OKX": lambda d: [i["baseCcy"].upper() for i in d.get("data", []) if i.get("state") == "live"],
        "Bybit": lambda d: [i["baseCoin"].upper() for i in d.get("result", {}).get("list", []) if i.get("status") == "Trading"],
        "Bitget": lambda d: [i["baseCoin"].upper() for i in d.get("data", []) if i.get("status") == "online"],
    }
    symbol_exchanges: dict[str, list[str]] = {}
    ok_exchanges: list[str] = []
    for ex, url in SPOT_ENDPOINTS.items():
        try:
            data = _http_get_json(url, timeout=10.0)
            syms = set(parsers[ex](data))
            if syms:
                ok_exchanges.append(ex)
                for sym in syms:
                    symbol_exchanges.setdefault(sym, []).append(ex)
        except Exception:
            continue
    return {
        "exchanges_ok": ok_exchanges,
        "total_symbols": len(symbol_exchanges),
        "symbols": {k: sorted(v) for k, v in symbol_exchanges.items()},
    }


def build_discovery_feed(out_path: Path) -> dict[str, Any]:
    now_iso = dt.datetime.now(TZ_BJ).isoformat(timespec="seconds")
    gh_items = fetch_github_prs()
    llama_items = fetch_defillama_untokenized()
    ct_items = fetch_ct_subdomains()
    spot_gate = fetch_major6_spot_gate()

    payload = {
        "schema_version": "1.0",
        "generated_at_iso": now_iso,
        "discovery_channels": [
            {
                "channel_id": "github_prs",
                "name": "GitHub 上游适配器 PR 抢跑流",
                "status": f"在线 · {len(gh_items)} 条",
                "lead_advantage": "比 DeFiLlama / 钱包目录正式上榜早 24–72 小时发现新项目",
                "items": gh_items,
            },
            {
                "channel_id": "ct_subdomains",
                "name": "证书透明度子域名雷达 (CT Logs)",
                "status": f"在线 · {len(ct_items)} 条",
                "lead_advantage": "发推官宣前捕获 claim. / points. / vault. 新入口（已过滤开发接口）",
                "items": ct_items,
            },
            {
                "channel_id": "onchain_vaults",
                "name": "无币新协议与金库异动探针",
                "status": f"在线 · {len(llama_items)} 条",
                "lead_advantage": "近 14 天新增未发币 DeFi 协议（含中文赛道与初评）",
                "items": llama_items,
            },
            {
                "channel_id": "topic_sprints",
                "name": "48–72h 热点专题快反追踪舱",
                "status": "交互式公式就绪",
                "lead_advantage": "突发大叙事出现时，定向搜捕全网带网址/合约的第一批冷门英文原帖",
                "items": [
                    {
                        "tag": "★★★ 抗量子/新叙事模板",
                        "title": "突发抗量子 / AI Agent 叙事快速搜捕公式",
                        "source": "Topic Sprint",
                        "time": "随时可用",
                        "detail": '("post-quantum" OR "WOTS+" OR "qubit" OR "x402") ("mint" OR "llms.txt" OR "0x") filter:links -filter:retweets -"giveaway"',
                        "url": "https://x.com/search?q=(%22post-quantum%22%20OR%20%22WOTS%2B%22%20OR%20%22qubit%22)%20(%22mint%22%20OR%20%22llms.txt%22%20OR%20%220x%22)%20filter%3Alinks%20-filter%3Aretweets%20-%22giveaway%22&f=live",
                    }
                ],
            },
        ],
        "major6_spot_gate": spot_gate,
    }

    # Preserve existing non-empty sections if running offline in a restricted environment
    if out_path.exists():
        try:
            old = json.loads(out_path.read_text(encoding="utf-8"))
            if not spot_gate["exchanges_ok"] and old.get("major6_spot_gate"):
                payload["major6_spot_gate"] = old["major6_spot_gate"]
        except Exception:
            pass

    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return payload


if __name__ == "__main__":
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent / "discovery_feed.json"
    res = build_discovery_feed(target)
    counts = {c["channel_id"]: len(c["items"]) for c in res["discovery_channels"]}
    print(f"Wrote {target} | channels={counts} | spot_exchanges_ok={len(res['major6_spot_gate']['exchanges_ok'])}/6")

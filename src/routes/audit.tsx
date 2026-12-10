import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { DeskShell } from "@/components/desk/shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/locale";
import { probeBtc } from "@/lib/server/functions";
import { fmtBarOpen, fmtPx } from "@/lib/utils";
import { indicatorLabel } from "@/lib/engine/types";

export const Route = createFileRoute("/audit")({
  component: Page,
});

type Tone = "ok" | "no" | "note";

function Card({
  n,
  title,
  tone,
  toneLabel,
  children,
}: {
  n: string;
  title: string;
  tone: Tone;
  toneLabel: string;
  children: ReactNode;
}) {
  return (
    <article className="rounded-lg border border-border bg-surface p-5 shadow-panel">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-xs text-subtle">{n}</span>
        <h2 className="font-display text-xl tracking-tight">{title}</h2>
        <Badge tone={tone === "ok" ? "long" : tone === "no" ? "short" : "warn"}>{toneLabel}</Badge>
      </div>
      <div className="mt-3 grid gap-3 text-sm leading-relaxed text-muted">{children}</div>
    </article>
  );
}

type Probe = Awaited<ReturnType<typeof probeBtc>>;

function ProbePanel({ fa }: { fa: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [data, setData] = useState<Probe | null>(null);

  async function run() {
    setBusy(true);
    setErr(null);
    try {
      setData(await probeBtc());
    } catch (e) {
      setErr(e instanceof Error ? e.message : "probe failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={run} disabled={busy}>
          {busy ? (fa ? "در حال اجرای موتور…" : "Running engines…") : fa ? "پروب زنده BTC 15m" : "Live BTC 15m probe"}
        </Button>
        {data ? (
          <span className="font-mono text-xs text-subtle" dir="ltr">
            {data.symbol} · {data.bars} bars · last {fmtBarOpen(data.lastBar)}
          </span>
        ) : null}
      </div>
      {err ? <p className="text-short">{err}</p> : null}
      {data ? (
        <div className="overflow-x-auto rounded-sm border border-border">
          <table className="w-full min-w-[520px] text-left text-sm" dir="ltr">
            <thead className="bg-bg-elev text-xs uppercase tracking-wide text-subtle">
              <tr>
                <th className="px-3 py-2 font-medium">Engine</th>
                <th className="px-3 py-2 font-medium">Fills</th>
                <th className="px-3 py-2 font-medium">Bias</th>
                <th className="px-3 py-2 font-medium">Armed</th>
                <th className="px-3 py-2 font-medium">Last fill</th>
              </tr>
            </thead>
            <tbody>
              {data.engines.map((e) => {
                const last = e.last[e.last.length - 1];
                return (
                  <tr key={e.name} className="border-t border-border">
                    <td className="px-3 py-2 text-fg">{indicatorLabel(e.name)}</td>
                    <td className="px-3 py-2 font-mono tabular">{e.count}</td>
                    <td className="px-3 py-2">{e.lastBias}</td>
                    <td className="px-3 py-2">{e.armed ?? "—"}</td>
                    <td className="px-3 py-2 text-xs">
                      {last
                        ? `${last.side} @ ${fmtPx(last.entry)} · ${fmtBarOpen(last.barTime)}`
                        : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p>
          {fa
            ? "کندل‌های بسته‌شدهٔ بیت‌کوین از بایننس/استر روی تایم‌فریم‌های بومی (5m/15m/1h/4h/1d/1w) می‌آید و هر ۱۰ موتور جدید روی همان سری اجرا می‌شود. اگر جدول پر شود، موتور عملیاتی است."
            : "Closed BTC perps candles from Binance/Aster on native timeframes (5m/15m/1h/4h/1d/1w), then all ten MOOTOOR engines run on the same series. A filled table means the engines are operational."}
        </p>
      )}
    </div>
  );
}

function Page() {
  const { locale } = useLocale();
  const fa = locale === "fa";

  return (
    <DeskShell>
      <h1 className="font-display text-3xl tracking-tight">{fa ? "ممیزی ربات" : "Bot audit"}</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted">
        {fa
          ? "مقایسهٔ خط‌به‌خط ده موتور جدید MOOTOOR با قوانین PineScript هر موتور و نحوهٔ اجرای لیمیت ربات."
          : "Line-by-line summary of the ten MOOTOOR PineScript engines and the bot's strict limit-only execution."}
      </p>

      <div className="mt-6 grid gap-4">
        <Card
          n="01"
          title={fa ? "قوانین اجرایی ربات" : "Execution contract"}
          tone="ok"
          toneLabel={fa ? "لیمیت بومی بدون قانون اضافه" : "Native limit · zero overrides"}
        >
          <p>
            {fa
              ? "همهٔ ۱۰ موتور فقط با سفارش لیمیت بومی خودشان وارد می‌شوند. ربات هیچ کف استاپ/تارگت، محدودیت TTL مصنوعی یا پیش‌لیمیت مصنوعی اضافه نمی‌کند."
              : "All 10 engines enter exclusively via their own native limit prices. The bot never injects extra SL/TP floors, artificial TTL caps, or synthetic overrides."}
          </p>
          <ul className="grid list-disc gap-1 ps-5">
            <li>
              {fa
                ? "هر تیک همهٔ کندل‌های ۵دقیقهٔ بسته‌شدهٔ بعد از ورود را به‌ترتیب زمانی می‌پیماید تا BE، Time-Stop، SL و TP دقیقاً به ترتیب رخداد واقعی ثبت شوند."
                : "Each tick walks every closed 5m bar chronologically from entry so BE moves, maxHold Time-Stops, SL, and TP exits execute in exact historical order."}
            </li>
            <li>
              {fa
                ? "پر شدن لیمیت، ابطال روی TP (APEX_1R5 و halcyon-aegis)، لغو در چرخش روند (APEX_1R)، ابطال کلوز-SL (خانوادهٔ halcyon) و گارد SL پیش از ورود (APEX_2R و خانوادهٔ TREX) دقیقاً طبق کد هر موتور انجام می‌شود."
                : "Limit fills, cancel-on-TP (APEX_1R5, halcyon-aegis), cancel-on-flip (APEX_1R), close-SL invalidation (halcyon family), and SL-before-tag guards (APEX_2R, TREX family) match each engine's spec."}
            </li>
            <li>
              {fa
                ? "اگر SL و TP در یک کندل هر دو بخورند، قرارداد استاندارد لاب استاپ برنده است."
                : "If SL and TP both trade inside the same 5m bar, the stop wins conservatively."}
            </li>
          </ul>
        </Card>

        <Card
          n="02"
          title={fa ? "مشخصات ده موتور MOOTOOR" : "Ten MOOTOOR engine specs"}
          tone="ok"
          toneLabel={fa ? "پورت وفادار ۱:۱" : "Strict 1:1 port"}
        >
          <ul className="grid list-disc gap-1 ps-5">
            <li>
              {fa
                ? "APEX_1R / APEX_1R5 / APEX_2R: ورود لیمیت 0.72 FTC. موتور APEX_1R فقط شورت ۵م با 1.0R، TTL ۲۴ کندل و لغو در چرخش روند؛ APEX_1R5 دوطرفه ۵م با 1.5R، TTL ۱۶ کندل و لغو روی TP؛ APEX_2R فقط شورت روی 5m/15m/1h/4h با 2.0R و TTL ۱۲ کندل."
                : "APEX_1R / APEX_1R5 / APEX_2R: 0.72 FTC limit entries. APEX_1R runs 5m short-only 1.0R with 24-bar TTL and flip-cancel; APEX_1R5 runs 5m both-sides 1.5R with 16-bar TTL and cancel-on-TP; APEX_2R runs 5m/15m/1h/4h short-only 2.0R with 12-bar TTL and SL-before-tag cancel."}
            </li>
            <li>
              {fa
                ? "halcyon-aegis / halcyon-orion / halcyon-vesper: باکس فشرده Coil Compressor روی ۵م (با قفل 15m) و تایم‌فریم‌های 15m/1h/4h، ورود لیمیت 0.38، استاپ 1.15 cATR (ابطال بر اساس کلوز)، تارگت 2.0R و TTL ۱۰ کندل (با سقف نگهداری ۹۶/۴۸/۲۸/۱۸ کندل در orion/vesper و گارد هم‌کندل در vesper)."
                : "halcyon-aegis / halcyon-orion / halcyon-vesper: Coil Compressor lock box on 5m (15m HTF lock) and 15m/1h/4h, 0.38 sweep limit, 1.15 cATR close-SL invalidation, 2.0R TP, and 10-bar TTL (aegis: cancel-on-TP; orion/vesper: 96/48/28/18 maxHoldBars; vesper: same-bar SL guard)."}
            </li>
            <li>
              {fa
                ? "ketex / SHETEX / T 1.2 / T1: ورود لیمیت 0.72 FTC با تایید MTF و TTL ۱۶ کندل (با SL-before-tag). ketex روی 15m/1h/4h با 2.0R؛ SHETEX با سپر هزینه 1.8R؛ T 1.2 با 1.2R و انتقال BE در 0.32R به +هزینه؛ T1 با 1.0R و انتقال BE در 0.35R+هزینه."
                : "ketex / SHETEX / T 1.2 / T1: MTF-aligned 0.72 FTC limits with 16-bar TTL and SL-before-tag guard. ketex on 15m/1h/4h at 2.0R; SHETEX with 1.8R cost shield; T 1.2 at 1.2R with BE @ 0.32R to +cost; T1 at 1.0R with BE @ 0.35R+cost."}
            </li>
          </ul>
        </Card>

        <Card
          n="03"
          title={fa ? "عملیاتی هست؟" : "Is it operational?"}
          tone="ok"
          toneLabel={fa ? "کاغذی بله — زنده با کلید" : "Paper yes — live with keys"}
        >
          <p>
            {fa
              ? "بله. اسکنر روی کلوز بار، صف هوشمند لیمیت، ژورنال، آنالیز فیل‌ها، مسیر ۵دقیقه (BE و Time-Stop)، و کرون به /api/tick یک حلقه کامل است. کاغذی بدون کلید با داده زنده پرپ کار می‌کند. زنده روی Hyperliquid / Lighter / Aster / OURBIT سفارش لیمیت و محافظ می‌فرستد."
              : "Yes. Closed-bar scanner, smart limit queue, journal, fill analysis, 5m exit management (BE and Time-Stop), and cron hitting /api/tick are a complete loop. Paper needs no keys and uses live perp data. Live submits limit + protective orders on Hyperliquid / Lighter / Aster / OURBIT."}
          </p>
          <ul className="grid list-disc gap-1 ps-5">
            <li>
              {fa
                ? "از دکمهٔ پایین برای پروب BTC 15m استفاده کن — اگر جدول پر شود، همهٔ ۱۰ موتور MOOTOOR روی داده واقعی اجرا شده‌اند."
                : "Use the BTC 15m probe below — a filled table means all 10 MOOTOOR engines ran on live candles."}
            </li>
            <li>
              {fa ? (
                <>
                  پین اپراتور را از{" "}
                  <Link to="/venues" className="text-long underline-offset-2 hover:underline">
                    صرافی‌ها
                  </Link>{" "}
                  بگذار، وگرنه لینک میز همه تنظیمات را باز می‌گذارد.
                </>
              ) : (
                <>
                  Set the operator PIN on{" "}
                  <Link to="/venues" className="text-long underline-offset-2 hover:underline">
                    Venues
                  </Link>{" "}
                  or the desk URL can change settings.
                </>
              )}
            </li>
          </ul>
          <ProbePanel fa={fa} />
        </Card>

        <Card
          n="04"
          title={fa ? "TP، BE و ابطال بومی" : "TP, BE & Native Rules"}
          tone="ok"
          toneLabel={fa ? "بومی هر موتور" : "Per-engine native"}
        >
          <pre className="overflow-x-auto rounded-sm bg-bg-elev p-3 font-mono text-xs text-fg" dir="ltr">
            {`APEX_1R                 5m short-only · 1.0R · 0.72 FTC · TTL 24b · cancelOnFlip
APEX_1R5                5m both-sides · 1.5R · 0.72 FTC · TTL 16b · cancelOnTp
APEX_2R                 5m/15m/1h/4h short-only · 2.0R · 0.72 FTC · TTL 12b · slBeforeTag
halcyon-aegis           5m(15m)/15m/1h/4h · 2.0R · 0.38 limit · close-SL · cancelOnTp · TTL 10b
halcyon-orion           5m(15m)/15m/1h/4h · 2.0R · 0.38 limit · close-SL · maxHold 96/48/28/18
halcyon-vesper          5m(15m)/15m/1h/4h · 2.0R · 0.38 limit · close-SL · sameBarSl · maxHold
ketex                   15m/1h/4h · 2.0R · 0.72 FTC · slBeforeTag · TTL 16b
SHETEX                  5m/15m/1h/4h · 1.8R · 0.72 FTC · 1.8R cost shield · slBeforeTag · TTL 16b
T 1.2                   5m/15m/1h/4h · 1.2R · 0.72 FTC · BE @ 0.32R -> +cost · TTL 16b
T1                      5m/15m/1h/4h · 1.0R · 0.72 FTC · BE @ (0.35R+cost) -> +cost · TTL 16b
same-bar SL+TP → SL`}
          </pre>
        </Card>
      </div>
    </DeskShell>
  );
}

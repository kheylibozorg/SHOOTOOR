import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { DeskShell } from "@/components/desk/shell";
import { StatusChip } from "@/components/desk/status-chip";
import { LimitOrdersTable, SignalsTable } from "@/components/desk/tables";
import { cancelQueuedLimitOrder, getDesk } from "@/lib/server/functions";
import { useLiveDesk } from "@/lib/use-live-desk";
import { useLocale } from "@/lib/locale";

export const Route = createFileRoute("/signals")({
  loader: () => getDesk(),
  component: Page,
});

function Page() {
  const data = Route.useLoaderData();
  const router = useRouter();
  const { t, locale } = useLocale();
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  useLiveDesk(20000);

  async function onCancel(id: number) {
    setCancellingId(id);
    try {
      await cancelQueuedLimitOrder({ data: { id } });
      await router.invalidate({ sync: true });
    } finally {
      setCancellingId(null);
    }
  }

  return (
    <DeskShell
      status={
        <StatusChip
          botEnabled={data.settings.botEnabled}
          mode={data.settings.mode}
          venue={data.settings.venue}
          lastTickAt={data.settings.lastTickAt}
          lastTickSource={data.settings.lastTickSource}
          durable={data.settings.durable}
        />
      }
    >
      <h1 className="font-display text-3xl tracking-tight">{t.signals}</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted">
        {locale === "fa"
          ? "ده موتور لیمیت بومی: APEX_1R، APEX_1R5، APEX_2R، halcyon-aegis، halcyon-orion، halcyon-vesper، ketex، SHETEX، T 1.2 و T1 — هر کدام با قوانین دقیق خودشان روی کندل بسته."
          : "Ten native limit-only engines: APEX_1R, APEX_1R5, APEX_2R, halcyon-aegis, halcyon-orion, halcyon-vesper, ketex, SHETEX, T 1.2, and T1 — strict per-engine rules on closed bars."}
      </p>
      <div className="mt-6 rounded-lg border border-border bg-surface p-4 shadow-panel">
        <h2 className="mb-3 text-sm font-medium">{t.limitQueue}</h2>
        <LimitOrdersTable
          rows={data.recentLimits ?? []}
          empty={t.noLimits}
          onCancel={onCancel}
          cancellingId={cancellingId}
          unlocked={data.lock.unlocked}
        />
      </div>
      <div className="mt-6 rounded-lg border border-border bg-surface p-4 shadow-panel">
        <h2 className="mb-3 text-sm font-medium">{t.recentSignals}</h2>
        <SignalsTable rows={data.signals} empty={t.noSignals} />
      </div>
    </DeskShell>
  );
}

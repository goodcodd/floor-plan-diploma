"use client";

import {
  AlertTriangleIcon,
  InfoIcon,
  SparklesIcon,
  XCircleIcon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { analyzeScheme } from "@/app/app/_actions/ai-analysis";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import type {
  AiAnalysisResult,
  LayoutConstraints,
  Severity,
} from "@/lib/ai/types";

interface AiAssistantPanelProps {
  schemeId: string;
  /** Whether the panel's tab is currently active (controls the auto-run). */
  active: boolean;
  /** Applies constraints by regenerating the layout (human-in-the-loop). */
  onApplyConstraints: (constraints: LayoutConstraints) => void;
  /** True while a regeneration triggered from this panel is in flight. */
  applyPending: boolean;
}

const SEVERITY_STYLES: Record<
  Severity,
  { icon: typeof InfoIcon; className: string }
> = {
  critical: { icon: XCircleIcon, className: "text-destructive" },
  warning: { icon: AlertTriangleIcon, className: "text-amber-600" },
  info: { icon: InfoIcon, className: "text-muted-foreground" },
};

export function AiAssistantPanel({
  schemeId,
  active,
  onApplyConstraints,
  applyPending,
}: AiAssistantPanelProps) {
  const [result, setResult] = useState<AiAnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [request, setRequest] = useState("");
  const [pending, startAnalysis] = useTransition();

  const run = useCallback(
    (userRequest?: string) => {
      setError(null);
      startAnalysis(async () => {
        const res = await analyzeScheme(schemeId, { userRequest });
        if ("error" in res) {
          setError(res.error);
        } else {
          setResult(res.data);
        }
      });
    },
    [schemeId],
  );

  // Auto-run once the first time the tab becomes active.
  const ranOnce = useRef(false);
  useEffect(() => {
    if (active && !ranOnce.current) {
      ranOnce.current = true;
      run();
    }
  }, [active, run]);

  return (
    <div className="space-y-4">
      {/* ── Free-form requirement (LLM interprets into constraints) ── */}
      <div className="space-y-1.5">
        <label htmlFor="ai-request" className="text-sm text-muted-foreground">
          Побажання (необов'язково)
        </label>
        <textarea
          id="ai-request"
          value={request}
          onChange={(e) => setRequest(e.target.value)}
          placeholder="напр. «більше місця біля входу», «ширші проходи»"
          rows={2}
          disabled={pending}
          className="w-full resize-none rounded-md border border-input bg-transparent px-2.5 py-1.5 text-sm shadow-sm outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
        />
      </div>

      <Button
        size="sm"
        onClick={() => run(request.trim() || undefined)}
        disabled={pending}
        className="w-full"
      >
        <SparklesIcon className="size-4" />
        <span className="ml-1.5">
          {pending
            ? "Аналізую…"
            : result
              ? "Проаналізувати знову"
              : "Аналізувати схему"}
        </span>
      </Button>

      {error && (
        <p className="rounded-md bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
          {error}
        </p>
      )}

      {result && (
        <>
          <Separator />

          {/* ── Summary ── */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Підсумок
              </span>
              <span
                className="text-[10px] text-muted-foreground"
                title={
                  result.llmUsed
                    ? "Збагачено мовною моделлю"
                    : "Локальний аналіз (без LLM)"
                }
              >
                {result.llmUsed ? "AI + правила" : "правила"}
              </span>
            </div>
            <p className="text-sm leading-snug">{result.summary}</p>
          </div>

          {/* ── Metrics ── */}
          <MetricsGrid result={result} />

          <Separator />

          {/* ── Problems ── */}
          <div className="space-y-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Проблеми ({result.problems.length})
            </span>
            {result.problems.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Просторових проблем не виявлено.
              </p>
            ) : (
              <ul className="space-y-2">
                {result.problems.map((p, i) => {
                  const { icon: Icon, className } = SEVERITY_STYLES[p.severity];
                  return (
                    <li
                      key={`${p.kind}-${i}`}
                      className="rounded-md border bg-muted/30 px-2.5 py-2"
                    >
                      <div className="flex items-start gap-2">
                        <Icon
                          className={`mt-0.5 size-3.5 shrink-0 ${className}`}
                        />
                        <div className="space-y-0.5">
                          <p className="text-xs font-medium leading-snug">
                            {p.title}
                          </p>
                          <p className="text-xs text-muted-foreground leading-snug">
                            {p.detail}
                          </p>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <Separator />

          {/* ── Recommendations ── */}
          <div className="space-y-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Рекомендації
            </span>
            <ul className="space-y-2">
              {result.recommendations.map((r) => {
                const { icon: Icon, className } = SEVERITY_STYLES[r.severity];
                return (
                  <li key={r.id} className="space-y-1.5">
                    <div className="flex items-start gap-2">
                      <Icon
                        className={`mt-0.5 size-3.5 shrink-0 ${className}`}
                      />
                      <p className="text-xs leading-snug">{r.text}</p>
                    </div>
                    {r.constraints && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={applyPending}
                        onClick={() =>
                          onApplyConstraints({
                            ...result.suggestedConstraints,
                            ...r.constraints,
                          })
                        }
                        className="ml-5 h-6 px-2 text-[11px]"
                      >
                        Застосувати
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          {/* ── Apply-all (human-in-the-loop) ── */}
          <Separator />
          <div className="space-y-1.5">
            <p className="text-xs text-muted-foreground">
              Перегенерувати схему за рекомендованими обмеженнями (відстань{" "}
              {result.suggestedConstraints.minSpacing} px, відступ{" "}
              {result.suggestedConstraints.padding} px):
            </p>
            <Button
              size="sm"
              variant="secondary"
              disabled={applyPending}
              onClick={() => onApplyConstraints(result.suggestedConstraints)}
              className="w-full"
            >
              {applyPending ? "Застосовую…" : "Застосувати всі рекомендації"}
            </Button>
            <p className="text-[10px] text-muted-foreground">
              Рішення лишається за вами — перегенерація замінить поточні столи.
            </p>
          </div>
        </>
      )}
    </div>
  );
}

// ─── Metrics grid ───────────────────────────────────────────────────────────

function MetricsGrid({ result }: { result: AiAnalysisResult }) {
  const m = result.metrics;
  const cells: Array<{ label: string; value: string; warn?: boolean }> = [
    { label: "Столів", value: String(m.tableCount) },
    { label: "Заповненість", value: `${Math.round(m.occupancy * 100)}%` },
    { label: "Рівномірність", value: `${Math.round(m.balance * 100)}%` },
    {
      label: "Перетини",
      value: String(m.overlapCount),
      warn: m.overlapCount > 0,
    },
    {
      label: "Поза межами",
      value: String(m.outOfBoundsCount),
      warn: m.outOfBoundsCount > 0,
    },
  ];
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {cells.map((c) => (
        <div
          key={c.label}
          className="rounded-md border bg-muted/30 px-2 py-1.5 text-center"
        >
          <div
            className={`text-sm font-semibold ${c.warn ? "text-destructive" : ""}`}
          >
            {c.value}
          </div>
          <div className="text-[10px] leading-tight text-muted-foreground">
            {c.label}
          </div>
        </div>
      ))}
    </div>
  );
}

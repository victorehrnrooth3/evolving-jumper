/**
 * Settings screen, direct port of settings_screen.py. One field per row,
 * arranged in two columns. Every field has a per-field validator and a
 * short description. Start is disabled while any field is invalid.
 */

import { useMemo, useState } from "react";

import { DEFAULT_CONFIG } from "../sim/defaults";
import type { Config } from "../sim/types";

type FieldKind = "int" | "float" | "bool";

interface FieldSpec {
  key: keyof Config;
  label: string;
  kind: FieldKind;
  description: string;
  column: 0 | 1;
  validator?: (s: string) => boolean;
}

const positiveInt = (s: string) => {
  const n = Number.parseInt(s, 10);
  return !Number.isNaN(n) && Number.isInteger(n) && n > 0 && String(n) === s.trim();
};
const nonNegativeInt = (s: string) => {
  const n = Number.parseInt(s, 10);
  return !Number.isNaN(n) && Number.isInteger(n) && n >= 0 && String(n) === s.trim();
};
const anyInt = (s: string) => {
  const n = Number.parseInt(s, 10);
  return !Number.isNaN(n) && Number.isInteger(n) && String(n) === s.trim();
};
const nonNegativeFloat = (s: string) => {
  const n = Number.parseFloat(s);
  return Number.isFinite(n) && n >= 0;
};
const positiveFloat = (s: string) => {
  const n = Number.parseFloat(s);
  return Number.isFinite(n) && n > 0;
};

function buildSpecs(bestGenomeExists: boolean): FieldSpec[] {
  const specs: FieldSpec[] = [
    {
      key: "pop_size",
      label: "pop_size",
      kind: "int",
      validator: positiveInt,
      description: "Creatures evaluated per generation.",
      column: 0,
    },
    {
      key: "elite_count",
      label: "elite_count",
      kind: "int",
      validator: positiveInt,
      description: "Top performers copied verbatim and used as parents.",
      column: 0,
    },
    {
      key: "mutation_sigma",
      label: "mutation_sigma",
      kind: "float",
      validator: nonNegativeFloat,
      description: "Stddev of Gaussian noise added to each child gene.",
      column: 0,
    },
    {
      key: "n_generations",
      label: "n_generations",
      kind: "int",
      validator: positiveInt,
      description: "How many generations to evolve.",
      column: 0,
    },
    {
      key: "duration",
      label: "duration",
      kind: "float",
      validator: positiveFloat,
      description: "Seconds of physics per fitness evaluation.",
      column: 0,
    },
    {
      key: "seed",
      label: "seed",
      kind: "int",
      validator: anyInt,
      description: "RNG seed. Negative = random each run.",
      column: 0,
    },
    {
      key: "useWorkers",
      label: "use_workers",
      kind: "bool",
      description: "Parallel fitness eval in Web Workers.",
      column: 0,
    },
    {
      key: "warm_start_copies",
      label: "warm_start_copies",
      kind: "int",
      validator: nonNegativeInt,
      description: "Population slots seeded with a saved best.",
      column: 0,
    },
    {
      key: "parsimony_coeff",
      label: "parsimony_coeff",
      kind: "float",
      validator: nonNegativeFloat,
      description: "Fitness penalty per extra joint beyond the root.",
      column: 1,
    },
    {
      key: "airborne_threshold",
      label: "airborne_threshold",
      kind: "float",
      validator: positiveFloat,
      description: "Px clearance at which the lift multiplier saturates.",
      column: 1,
    },
    {
      key: "lift_weight",
      label: "lift_weight",
      kind: "float",
      validator: nonNegativeFloat,
      description: "Weight on peak clearance-weighted CoM lift.",
      column: 1,
    },
    {
      key: "bootstrap_weight",
      label: "bootstrap_weight",
      kind: "float",
      validator: nonNegativeFloat,
      description: "Tiny gradient from raw CoM rise; helps cold-start.",
      column: 1,
    },
    {
      key: "integrated_bonus",
      label: "integrated_bonus",
      kind: "float",
      validator: nonNegativeFloat,
      description: "Weight on time-integrated lift. 0 disables it.",
      column: 1,
    },
    {
      key: "max_clearance_weight",
      label: "max_clearance_weight",
      kind: "float",
      validator: nonNegativeFloat,
      description: "Weight on peak clearance (current primary driver).",
      column: 1,
    },
  ];
  if (bestGenomeExists) {
    specs.push({
      key: "warm_start",
      label: "warm_start",
      kind: "bool",
      description: "Continue from the saved best genome.",
      column: 1,
    });
  }
  return specs;
}

function coerce(kind: FieldKind, s: string): number {
  if (kind === "int") return Number.parseInt(s, 10);
  return Number.parseFloat(s);
}

export interface SettingsScreenProps {
  initial: Config;
  bestGenomeExists: boolean;
  onStart: (config: Config) => void;
  onQuit: () => void;
}

export function SettingsScreen({
  initial,
  bestGenomeExists,
  onStart,
  onQuit,
}: SettingsScreenProps) {
  const specs = useMemo(() => buildSpecs(bestGenomeExists), [bestGenomeExists]);

  const [textValues, setTextValues] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const spec of specs) {
      if (spec.kind !== "bool") {
        out[spec.key] = String(initial[spec.key] ?? DEFAULT_CONFIG[spec.key]);
      }
    }
    return out;
  });

  const [boolValues, setBoolValues] = useState<Record<string, boolean>>(() => {
    const out: Record<string, boolean> = {};
    for (const spec of specs) {
      if (spec.kind === "bool") {
        out[spec.key] = Boolean(
          initial[spec.key] ?? DEFAULT_CONFIG[spec.key],
        );
      }
    }
    return out;
  });

  function resetDefaults() {
    const nextText: Record<string, string> = {};
    const nextBool: Record<string, boolean> = {};
    for (const spec of specs) {
      if (spec.kind === "bool") {
        nextBool[spec.key] = Boolean(DEFAULT_CONFIG[spec.key]);
      } else {
        nextText[spec.key] = String(DEFAULT_CONFIG[spec.key]);
      }
    }
    setTextValues(nextText);
    setBoolValues(nextBool);
  }

  const invalidKeys = specs.filter(
    (s) =>
      s.kind !== "bool" &&
      s.validator &&
      !s.validator(textValues[s.key] ?? ""),
  );
  const allValid = invalidKeys.length === 0;

  function handleStart() {
    if (!allValid) return;
    const next: Config = { ...initial };
    for (const spec of specs) {
      if (spec.kind === "bool") {
        (next as unknown as Record<string, unknown>)[spec.key] =
          boolValues[spec.key];
      } else {
        (next as unknown as Record<string, unknown>)[spec.key] = coerce(
          spec.kind,
          textValues[spec.key],
        );
      }
    }
    if (!bestGenomeExists) next.warm_start = false;
    onStart(next);
  }

  const col0 = specs.filter((s) => s.column === 0);
  const col1 = specs.filter((s) => s.column === 1);

  return (
    <div className="flex h-full flex-col bg-bg text-text">
      <header className="px-6 pt-6 text-center">
        <h1 className="text-3xl font-bold text-accent">Evolving Jumper</h1>
        <p className="mt-1 text-sm text-[color:rgb(180,200,255)]">
          Configure the run, then press Start Evolution
        </p>
      </header>

      <div className="flex-1 overflow-auto px-6 py-4">
        <div className="grid max-w-6xl grid-cols-1 gap-x-8 gap-y-4 md:grid-cols-2">
          {[col0, col1].map((column, colIdx) => (
            <div key={colIdx} className="space-y-4">
              {column.map((spec) => (
                <FieldRow
                  key={spec.key}
                  spec={spec}
                  textValue={textValues[spec.key]}
                  boolValue={boolValues[spec.key]}
                  onTextChange={(v) =>
                    setTextValues((prev) => ({ ...prev, [spec.key]: v }))
                  }
                  onBoolChange={(v) =>
                    setBoolValues((prev) => ({ ...prev, [spec.key]: v }))
                  }
                />
              ))}
            </div>
          ))}
        </div>
      </div>

      <footer className="flex items-center justify-between border-t border-border bg-bg px-6 py-4">
        <button
          type="button"
          className="btn-danger"
          onClick={onQuit}
        >
          Quit
        </button>
        <div className="flex items-center gap-3">
          {!allValid ? (
            <span className="text-xs text-borderError">
              Some fields are invalid. Fix them to start.
            </span>
          ) : null}
          <button
            type="button"
            className="btn-default"
            onClick={resetDefaults}
          >
            Reset to Defaults
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={!allValid}
            onClick={handleStart}
          >
            Start Evolution
          </button>
        </div>
      </footer>
    </div>
  );
}

interface FieldRowProps {
  spec: FieldSpec;
  textValue: string | undefined;
  boolValue: boolean | undefined;
  onTextChange: (v: string) => void;
  onBoolChange: (v: boolean) => void;
}

function FieldRow({
  spec,
  textValue,
  boolValue,
  onTextChange,
  onBoolChange,
}: FieldRowProps) {
  const invalid =
    spec.kind !== "bool" &&
    spec.validator !== undefined &&
    !spec.validator(textValue ?? "");

  return (
    <div>
      <div className="flex items-center gap-3">
        <label
          htmlFor={`field-${spec.key}`}
          className="w-48 shrink-0 text-sm"
        >
          {spec.label}
        </label>
        {spec.kind === "bool" ? (
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              id={`field-${spec.key}`}
              type="checkbox"
              className="h-4 w-4 cursor-pointer accent-primary"
              checked={Boolean(boolValue)}
              onChange={(e) => onBoolChange(e.target.checked)}
            />
            <span className="text-textDim">
              {boolValue ? "enabled" : "disabled"}
            </span>
          </label>
        ) : (
          <input
            id={`field-${spec.key}`}
            type="text"
            className={`field-input w-32 ${invalid ? "invalid" : ""}`}
            value={textValue ?? ""}
            onChange={(e) => onTextChange(e.target.value)}
          />
        )}
      </div>
      <p
        className={`mt-1 text-xs ${
          invalid ? "text-borderError" : "text-textDim"
        }`}
      >
        {spec.description}
      </p>
    </div>
  );
}

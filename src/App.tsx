/**
 * Top-level application. State machine:
 *   SETTINGS -> LIVE -> WINNER -> (SETTINGS or LIVE via Re-run)
 *
 * Mirrors the run() function in app.py. Quit from LIVE or WINNER drops
 * back to the Settings screen (there is no real "quit the tab" in the
 * browser; closing the tab does that).
 */

import { useCallback, useState } from "react";

import { LiveView } from "./components/LiveView";
import { SettingsScreen } from "./components/SettingsScreen";
import { WinnerView } from "./components/WinnerView";
import { DEFAULT_CONFIG } from "./sim/defaults";
import { hasBestGenome, loadBestGenome } from "./sim/storage";
import type { Config, GenerationStats } from "./sim/types";

type Phase =
  | { kind: "settings" }
  | { kind: "live"; config: Config; warmGenome: Float64Array | null }
  | {
      kind: "winner";
      config: Config;
      genome: Float64Array;
      history: GenerationStats[];
    };

export default function App() {
  const [config, setConfig] = useState<Config>(DEFAULT_CONFIG);
  const [phase, setPhase] = useState<Phase>({ kind: "settings" });

  const bestGenomeExists = hasBestGenome();

  const startRun = useCallback(
    (next: Config) => {
      setConfig(next);
      const warm =
        next.warm_start && bestGenomeExists ? loadBestGenome() : null;
      setPhase({ kind: "live", config: next, warmGenome: warm });
    },
    [bestGenomeExists],
  );

  if (phase.kind === "settings") {
    return (
      <SettingsScreen
        initial={config}
        bestGenomeExists={bestGenomeExists}
        onStart={startRun}
        onQuit={() => {
          // No-op in a browser: there is no OS-level "quit". We simply stay
          // on the settings screen so the user can start again or close
          // the tab.
        }}
      />
    );
  }

  if (phase.kind === "live") {
    return (
      <LiveView
        config={phase.config}
        warmGenome={phase.warmGenome}
        onQuit={() => setPhase({ kind: "settings" })}
        onDone={(result) => {
          if (result.genome === null) {
            setPhase({ kind: "settings" });
            return;
          }
          setPhase({
            kind: "winner",
            config: phase.config,
            genome: result.genome,
            history: result.history,
          });
        }}
      />
    );
  }

  return (
    <WinnerView
      config={phase.config}
      genome={phase.genome}
      history={phase.history}
      onQuit={() => setPhase({ kind: "settings" })}
      onSettings={() => setPhase({ kind: "settings" })}
      onRerun={() =>
        setPhase({
          kind: "live",
          config: phase.config,
          warmGenome:
            phase.config.warm_start && hasBestGenome()
              ? loadBestGenome()
              : null,
        })
      }
    />
  );
}

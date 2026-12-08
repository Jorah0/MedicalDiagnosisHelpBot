import { useCallback, useEffect, useRef, useState } from "react";
import type { VaultKeys } from "../../vault/crypto";
import { emptyPsychRecord, normalizePsychRecord, type PsychRecord } from "../../psych/model";
import { touchVault } from "../../vault/session";
import { loadWellbeing, saveWellbeing } from "../../vault/vault";

/** One person's wellbeing record: decrypted on load, re-encrypted on every change. */
export function usePsychRecord(patientId: string, key: VaultKeys) {
  const [record, setRecord] = useState<PsychRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef<PsychRecord | null>(null);
  // Saves run one after another so an older version can never overwrite a newer one.
  const queue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let live = true;
    setRecord(null);
    setError(null);
    loadWellbeing(key, patientId)
      .then((doc) => {
        if (!live) return;
        latest.current = normalizePsychRecord(doc);
        setRecord(latest.current);
      })
      .catch(() => live && setError("Could not decrypt this wellbeing record."));
    return () => {
      live = false;
    };
  }, [patientId, key]);

  const update = useCallback(
    (change: (r: PsychRecord) => PsychRecord) => {
      const next = change(latest.current ?? emptyPsychRecord());
      latest.current = next;
      setRecord(next);
      touchVault();
      queue.current = queue.current
        .then(() => saveWellbeing(key, patientId, next))
        .catch(() => setError("Saving failed: the last change may not be stored. Check browser storage space."));
    },
    [patientId, key],
  );

  return { record, error, update };
}

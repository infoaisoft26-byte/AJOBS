import React, { useEffect, useState } from "react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "../../../firebase";

/** Jobs this candidate applied to, shown inside the admin's candidate profile. */
export default function CandidateApplications({ uid, email }: { uid: string; email?: string }) {
  const [items, setItems] = useState<any[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setItems(null);
    setFailed(false);
    // Signed-in applications carry the uid; public quick-apply ones may only carry the email.
    const lookups: [string, string][] = [["candidateId", uid], ["userId", uid]];
    if (email) lookups.push(["email", email], ["candidateEmail", email]);
    Promise.all(lookups.map(([field, value]) => getDocs(query(collection(db, "applications"), where(field, "==", value)))))
      .then((snaps) => {
        const found = new Map<string, any>();
        snaps.forEach((snap) => snap.forEach((d) => found.set(d.id, { id: d.id, ...d.data() })));
        if (!cancelled) setItems([...found.values()]);
      })
      .catch((e) => {
        console.warn("[CandidateApplications]", e);
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [uid, email]);

  const date = (v: any) => {
    const d = v?.toDate ? v.toDate() : v ? new Date(v) : null;
    return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("en-IN") : "";
  };

  return (
    <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
      <h3 className="font-bold text-white">Applied Jobs{items ? ` (${items.length})` : ""}</h3>
      {failed ? (
        <p className="text-rose-400">Could not load applications.</p>
      ) : !items ? (
        <p className="text-slate-400">Loading…</p>
      ) : items.length === 0 ? (
        <p className="text-slate-400">No job applications yet.</p>
      ) : (
        items.map((a) => (
          <div key={a.id} className="flex justify-between gap-3 border-t border-slate-800 pt-2">
            <div>
              <p className="font-semibold text-slate-200">{a.jobTitle || a.jobId || "Job"}</p>
              <p className="text-slate-400">{[a.companyName, date(a.appliedAt || a.createdAt)].filter(Boolean).join(" • ")}</p>
            </div>
            <p className="text-slate-300">{a.status || a.applicationStatus || ""}</p>
          </div>
        ))
      )}
    </div>
  );
}

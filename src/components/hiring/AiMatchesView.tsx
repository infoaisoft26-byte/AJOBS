import React, { useEffect, useState } from "react";
import { auth } from "../../firebase";

interface Match {
  name: string;
  role: string;
  location: string;
  experience: string;
  matchedSkills: string[];
  requiredSkillCount: number;
  score: number;
}

interface Result {
  jobs: { id: string; title: string; approved: boolean }[];
  jobId: string;
  approved: boolean;
  matches: Match[];
}

// Extra props are accepted so existing callers keep working; data comes from the server.
export default function AiMatchesView(_props: Record<string, unknown>) {
  const [selected, setSelected] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setError("");
      try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) throw new Error("Please sign in again.");
        const res = await fetch(`/api/recruiter/recommended-candidates?jobId=${encodeURIComponent(selected)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data.message || "Unable to load recommendations.");
        if (!cancelled) setResult(data);
      } catch (e: any) {
        if (!cancelled) setError(e.message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selected, refreshKey]);

  const box = "p-6 rounded-3xl bg-[#17111F]/80 border border-purple-500/20 text-sm text-slate-400";

  return (
    <div className="space-y-4" id="ai-matches-view">
      <div className={`${box} flex flex-col sm:flex-row sm:items-center justify-between gap-3`}>
        <div>
          <h2 className="text-xl font-black text-white">Recommended Candidates</h2>
          <p className="text-xs">Registered AIJOBS profiles matched on your job's required skills.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {result && result.jobs.length > 0 && (
          <select
            aria-label="Job"
            value={result.jobId}
            onChange={(e) => setSelected(e.target.value)}
            className="px-4 py-2.5 rounded-2xl bg-[#0e0a14] border border-cyan-500/40 text-xs font-bold text-white max-w-full"
          >
            {result.jobs.map((job) => (
              <option key={job.id} value={job.id}>
                {job.title}
                {job.approved ? "" : " (awaiting approval)"}
              </option>
            ))}
          </select>
          )}
          <button
            type="button"
            onClick={() => setRefreshKey(value => value + 1)}
            disabled={!result?.approved}
            className="px-3 py-2.5 rounded-2xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-200 text-xs font-bold disabled:opacity-40"
          >
            Refresh 5 suggestions
          </button>
        </div>
      </div>

      {error ? (
        <div className={box}>{error}</div>
      ) : !result ? (
        <div className={box}>Loading…</div>
      ) : result.jobs.length === 0 ? (
        <div className={box}>Post a job to see recommended candidates.</div>
      ) : !result.approved ? (
        <div className={box}>Recommendations appear after AIJOBS approves this job.</div>
      ) : result.matches.length === 0 ? (
        <div className={box}>No registered candidate profile matches this job yet.</div>
      ) : (
        <>
        <p className="text-[11px] text-slate-400">Showing {result.matches.length} real candidates selected from {result.qualifiedPoolSize || result.matches.length} skill-matched profiles. Refresh to get another randomized shortlist. Contact details remain protected.</p>
        {result.matches.map((match, index) => (
          <div key={index} className={`${box} space-y-2`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-base font-extrabold text-white">{match.name}</p>
                <p className="text-xs">{[match.role, match.location, match.experience && `Experience: ${match.experience}`].filter(Boolean).join(" • ")}</p>
              </div>
              <p className="text-xl font-black text-cyan-300">{match.score}%</p>
            </div>
            {match.matchedSkills.length > 0 && (
              <p className="text-xs text-slate-300">
                Matches {match.matchedSkills.length} of {match.requiredSkillCount} required skills: {match.matchedSkills.join(", ")}
              </p>
            )}
          </div>
        ))}
        </>
      )}
    </div>
  );
}

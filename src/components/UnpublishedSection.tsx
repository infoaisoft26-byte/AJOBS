import { X } from "lucide-react";

export const UNPUBLISHED_SECTIONS: Record<string, string> = {
  companies: "Companies",
  consultancies: "Consultancies",
  "career-guidance": "Career Advice",
  "career-tools": "Career Tools",
};

interface Props {
  title: string;
  onClose: () => void;
  onBrowseJobs: () => void;
}

export default function UnpublishedSection({ title, onClose, onBrowseJobs }: Props) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
      <div className="relative w-full max-w-md rounded-2xl border border-white/10 bg-[#09090f] p-8 text-center text-white shadow-2xl">
        <button onClick={onClose} aria-label="Close" className="absolute right-4 top-4 p-2 rounded-full text-gray-400 hover:text-white hover:bg-white/10 cursor-pointer">
          <X className="w-5 h-5" />
        </button>
        <h2 className="text-xl font-extrabold">{title}</h2>
        <p className="mt-3 text-sm text-gray-400">This section is not published yet.</p>
        <button onClick={onBrowseJobs} className="mt-6 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-sm font-bold cursor-pointer">
          Browse job openings
        </button>
      </div>
    </div>
  );
}

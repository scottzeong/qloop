import { KeyRound, X, Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";

export default function ChangePasswordModal({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNext, setShowNext] = useState(false);

  const changePw = trpc.auth.changePassword.useMutation({
    onSuccess: () => {
      toast.success("비밀번호가 변경되었습니다.");
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (next !== confirm) {
      toast.error("새 비밀번호가 일치하지 않습니다.");
      return;
    }
    if (next.length < 8) {
      toast.error("새 비밀번호는 최소 8자 이상이어야 합니다.");
      return;
    }
    changePw.mutate({ currentPassword: current, newPassword: next });
  };

  return (
    <div className="fixed inset-0 bg-[#15181E]/35 backdrop-blur-[2px] z-[200] flex items-center justify-center p-4">
      <div className="bg-card border border-[var(--line)] rounded-2xl shadow-[0_24px_60px_-20px_rgba(20,28,45,0.35)] w-full max-w-sm overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-[var(--wash)]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: "var(--pm-indigo-light)" }}>
              <KeyRound size={15} style={{ color: "var(--pm-indigo)" }} />
            </div>
            <h2 className="text-base font-semibold text-[var(--ink)]">비밀번호 변경</h2>
          </div>
          <button onClick={onClose} className="text-[var(--faint)] hover:text-[var(--ink)] transition-colors p-1 rounded-md hover:bg-[var(--wash-2)]">
            <X size={16} />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-6 flex flex-col gap-4">
          {/* Current Password */}
          <div className="flex flex-col gap-1.5">
            <label className="pm-label">현재 비밀번호</label>
            <div className="relative">
              <input
                type={showCurrent ? "text" : "password"}
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
                className="pm-input pr-9 w-full"
                placeholder="현재 비밀번호 입력"
                required
                autoFocus
              />
              <button
                type="button"
                onClick={() => setShowCurrent((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--faint)] hover:text-[var(--ink-soft)]"
              >
                {showCurrent ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </div>

          {/* New Password */}
          <div className="flex flex-col gap-1.5">
            <label className="pm-label">새 비밀번호</label>
            <div className="relative">
              <input
                type={showNext ? "text" : "password"}
                value={next}
                onChange={(e) => setNext(e.target.value)}
                className="pm-input pr-9 w-full"
                placeholder="8자 이상 입력"
                required
              />
              <button
                type="button"
                onClick={() => setShowNext((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--faint)] hover:text-[var(--ink-soft)]"
              >
                {showNext ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </div>

          {/* Confirm Password */}
          <div className="flex flex-col gap-1.5">
            <label className="pm-label">새 비밀번호 확인</label>
            <input
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className="pm-input w-full"
              placeholder="동일한 비밀번호 재입력"
              required
            />
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2.5 rounded-xl border border-[var(--line)] text-sm font-medium text-[var(--ink-soft)] hover:bg-[var(--wash-2)] transition-colors"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={changePw.isPending}
              className="flex-1 px-4 py-2.5 rounded-xl text-sm font-semibold text-white transition-colors disabled:opacity-60"
              style={{ backgroundColor: "var(--pm-indigo)" }}
            >
              {changePw.isPending ? "변경 중…" : "변경"}
            </button>
          </div>
   
        </form>
      </div>
    </div>
  );
}

import { ArrowLeft } from "lucide-react";
import { useLocation } from "wouter";
import Wordmark from "@/components/Wordmark";

export default function NotFound() {
  const [, setLocation] = useLocation();

  return (
    <div className="min-h-screen w-full q-paper flex flex-col">
      <header className="border-b border-[var(--line)]">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center">
          <button type="button" onClick={() => setLocation("/")} className="rounded-md">
            <Wordmark />
          </button>
        </div>
      </header>
      <main className="flex-1 flex items-center justify-center px-6">
        <div className="text-center max-w-md">
          <p className="q-serif text-[5.5rem] leading-none font-semibold text-[var(--line-strong)] mb-6">404</p>
          <h1 className="text-2xl font-semibold text-[var(--ink)] mb-3">Page Not Found</h1>
          <p className="text-[15px] text-[var(--subtle)] leading-relaxed mb-9">
            Sorry, the page you are looking for doesn't exist.
            <br />
            It may have been moved or deleted.
          </p>
          <button
            type="button"
            onClick={() => setLocation("/")}
            className="inline-flex items-center gap-2 bg-[var(--navy)] text-white px-5 py-3 rounded-lg text-sm font-semibold hover:bg-[var(--navy-dark)] transition-colors"
          >
            <ArrowLeft size={15} />
            Go Home
          </button>
        </div>
      </main>
    </div>
  );
}

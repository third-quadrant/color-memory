import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router";
import { dailyDay, dailyLink, formatDailyDay, parseDaily, readDailyBest, type Daily } from "../lib/color-daily";
import { formatPoints } from "../lib/color-game";

export const dailyTitle = "오늘의 5색";
const points = (score: number) => `${formatPoints(score / 100)}점`;

function ShareLink({ day }: { day: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "manual">("idle");
  const copy = async () => {
    const url = dailyLink(window.location.href, day);
    try {
      await navigator.clipboard.writeText(url);
      setStatus("copied");
    } catch {
      setStatus("manual");
    }
  };
  return (
    <div className="cm-daily-share">
      <button type="button" className="cm-daily-text-button" onClick={copy}>초대 링크 복사</button>
      <p role="status">{status === "copied" ? "링크를 복사했어요." : status === "manual" ? "아래 주소를 직접 복사해 주세요." : ""}</p>
      {status === "manual" && <input type="url" aria-label="공유 링크 주소" readOnly value={dailyLink(window.location.href, day)} onFocus={event => event.currentTarget.select()} />}
    </div>
  );
}

export function DailyEntry({ onStart }: { onStart: (daily: Daily) => void }) {
  const { pathname, search } = useLocation();
  const [today, setToday] = useState(dailyDay);
  useEffect(() => {
    const update = () => setToday(dailyDay());
    const timer = window.setInterval(update, 1000);
    window.addEventListener("focus", update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, []);
  const invite = parseDaily(search);
  const daily = invite ?? { day: today };
  const best = readDailyBest(daily.day);
  return (
    <section className="cm-daily-entry" aria-labelledby="daily-title">
      <header className="cm-daily-head">
        <h2 id="daily-title">{dailyTitle}</h2>
        <time dateTime={daily.day}>{formatDailyDay(daily.day)}</time>
      </header>
      <p>{invite ? "링크에 담긴 날짜의 5색에 도전해 보세요." : "한국시간 자정마다 모두에게 같은 5가지 색이 나와요."}</p>
      {best !== undefined && (
        <div className="cm-daily-scores">
          <span>내 최고 <strong>{points(best)}</strong></span>
        </div>
      )}
      <div className="cm-daily-actions">
        <button type="button" className="cm-action" onClick={() => onStart(daily)}>{invite ? "공유된 도전 시작" : "오늘의 도전 시작"}</button>
        <ShareLink key={daily.day} day={daily.day} />
      </div>
      {invite && daily.day !== today && <Link className="cm-daily-text-button" to={{ pathname, search: "" }}>오늘 날짜 도전 보기</Link>}
    </section>
  );
}

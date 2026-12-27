import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router";
import { dailyDay, dailyLink, dailyPalette, dailyStreak, formatDailyDay, parseDaily, readDailyBest, readDailyDays, type Daily } from "../lib/color-daily";
import { formatPoints } from "../lib/color-game";
import { renderedRgb, rgbCss } from "../lib/perceptual-color";

export const dailyTitle = "오늘의 5색";
const points = (score: number) => `${formatPoints(score / 100)}점`;

export function CopyLink({ url }: { url: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "manual">("idle");
  const copy = async () => {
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
      {status === "manual" && <input type="url" aria-label="공유 링크 주소" readOnly value={url} onFocus={event => event.currentTarget.select()} />}
    </div>
  );
}

/** The last seven days. A day played on time takes its own first color, so today's stays hidden until it is finished. */
export function DailyStreak({ today, finished, animate }: { today: string; finished?: boolean; animate?: boolean }) {
  const days = readDailyDays();
  const { count, done, week } = dailyStreak(finished ? [...days, today] : days, today);
  return (
    <div className="cm-streak">
      <span className="cm-streak-days" role="img" aria-label={`최근 7일 중 ${week.filter(item => item.played).length}일 도전`}>
        {week.map(item => <i key={item.day} data-new={(animate && item.day === today) || undefined}
          style={item.played ? { background: rgbCss(renderedRgb(dailyPalette(item.day)[0]!)), borderColor: "transparent" } : undefined} />)}
      </span>
      <strong>{done ? `${count}일 연속` : `오늘 하면 ${count + 1}일째`}</strong>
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
        <h2 id="daily-title" className="sr-only">{dailyTitle}</h2>
        <time dateTime={daily.day}>{formatDailyDay(daily.day)}</time>
      </header>
      <p>{invite ? "링크에 담긴 날짜의 5색에 도전해 보세요." : "한국시간 자정마다 모두에게 같은 5가지 색이 나와요."}</p>
      {best !== undefined && (
        <div className="cm-daily-scores">
          <span>내 최고 <strong>{points(best)}</strong></span>
        </div>
      )}
      {daily.day === today && <DailyStreak today={today} />}
      <div className="cm-daily-actions">
        <button type="button" className="cm-action cm-action--solid" onClick={() => onStart(daily)}>{invite ? "공유된 도전 시작" : "오늘의 도전 시작"}</button>
        <CopyLink key={daily.day} url={dailyLink(window.location.href, daily.day)} />
      </div>
      {invite && daily.day !== today && <Link className="cm-daily-text-button" to={{ pathname, search: "?play=single" }}>오늘 날짜 도전 보기</Link>}
    </section>
  );
}

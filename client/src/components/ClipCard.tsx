import { useState } from "react";
import { Play } from "lucide-react";
import { toClock, type Clip } from "@shared/clips";

/**
 * A short piece of a church YouTube video. Only a still picture loads until someone taps Play, and the
 * video streams, so nothing is saved on the phone.
 */
export default function ClipCard({ clip, from }: { clip: Clip; from?: string }) {
  const [playing, setPlaying] = useState(false);
  const src = `https://www.youtube-nocookie.com/embed/${clip.videoId}?autoplay=1&playsinline=1&rel=0&start=${clip.startAt}&end=${clip.endAt}`;
  return (
    <article className="clip-card">
      {playing ? (
        <iframe
          src={src}
          title={clip.title}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          // YouTube won't play without knowing which site is asking.
          referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : (
        <button type="button" className="clip-play" onClick={() => setPlaying(true)} aria-label={`Play ${clip.title}`}>
          <img src={`https://i.ytimg.com/vi/${clip.videoId}/hqdefault.jpg`} alt="" loading="lazy" onError={e => (e.currentTarget.style.visibility = "hidden")} />
          <span aria-hidden>
            <Play size={34} fill="currentColor" />
          </span>
        </button>
      )}
      <div>
        <h3>{clip.title}</h3>
        <p>
          {from && `${from} · `}
          {toClock(clip.endAt - clip.startAt)}
        </p>
      </div>
    </article>
  );
}

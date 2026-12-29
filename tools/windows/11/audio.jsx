/* The music app's player element.

   Upstream renders react-player, which carries a provider for YouTube,
   Vimeo, Twitch, SoundCloud, Mixcloud, Wistia, Streamable, DailyMotion,
   Facebook and five others, and reaches a CDN for the hls and dash builds
   it might need. None of that is wanted here: the app now plays mp3s off
   /music/ on this origin, which is one <audio> element.

   The props are the ones spotify.jsx already passes, so the component
   itself is untouched; `config` is react-player's and is ignored. The
   element keeps the id the seek bar looks for. */
import React, { useEffect, useRef } from "react";

export default function Player(props) {
  const ref = useRef(null);

  useEffect(() => {
    const a = ref.current;
    if (a) { a.volume = Math.max(0, Math.min(1, props.volume)); }
  }, [props.volume]);

  useEffect(() => {
    const a = ref.current;
    if (!a) { return; }
    if (props.playing) { a.play().catch(() => {}); } else { a.pause(); }
  }, [props.playing, props.url]);

  const progress = (e) => {
    if (!props.onProgress) { return; }
    const a = e.currentTarget;
    props.onProgress({
      playedSeconds: a.currentTime,
      played: a.duration ? a.currentTime / a.duration : 0
    });
  };

  return (
    <audio
      ref={ref}
      id="audiosrc"
      className={props.className}
      src={props.url}
      loop={props.loop}
      preload="metadata"
      onPlay={props.onPlay}
      onPause={props.onPause}
      onEnded={props.onEnded}
      onTimeUpdate={progress}
    />
  );
}

'use client';
import { useEffect, useRef, useState } from 'react';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { analyzeClip } from '@/lib/videoAnalysis';
import type { LiftKind } from '@/services/formReview';
import { Button } from '@/components/ui';
import { HealthSources } from '@/components/learn/HealthSources';
import { signed } from '@/services/trainingReview';

type Result = Awaited<ReturnType<typeof analyzeClip>>;
type Clip = { url: string; result?: Result };
function Metrics({ result: r, seek }: { result: Result; seek: (time: number) => void }) {
  const joint = r.cycles.length;
  return (
    <section className="rounded-card bg-card p-4 space-y-2 text-subhead">
      <p className="font-semibold text-headline">
        {r.coverage < 0.65 ? 'Tracking incomplete' : joint + ' full cycles detected'}
      </p>
      <p className="text-ink-2">
        {Math.round(100 * r.coverage)}% tracked · {r.side} side
      </p>
      {!joint && (
        <p>
          Keep your joints visible from the side. Start and finish with the working limb extended. Partial
          cycles may be missed.
        </p>
      )}
      {r.spread != null && <p>Angle range varied by {r.spread}° across reps.</p>}
      {r.slowdown != null && (
        <p>
          Last vs first rep · {signed(r.slowdown)} s lifting · {signed(r.arcChange!)}° movement range
        </p>
      )}
      {!!joint && (
        <div className="overflow-auto">
          <table className="w-full text-caption tabular-nums text-right">
            <thead>
              <tr>
                {['Rep', 'Min °', 'Arc °', 'Lower', 'Lift', 'L/R gap'].map((t) => (
                  <th key={t} className="p-1">
                    {t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.cycles.map((rep, i) => (
                <tr key={rep.start} className="border-t border-sep">
                  <td>
                    <button className="text-action min-h-[44px] px-2" onClick={() => seek(rep.start)}>
                      ▶ {i + 1}
                    </button>
                  </td>
                  <td>{rep.bottom}°</td>
                  <td>{rep.arc}°</td>
                  <td>{rep.lower.toFixed(1)}s</td>
                  <td>{rep.lift.toFixed(1)}s</td>
                  <td>{rep.difference == null ? '—' : rep.difference + '°'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default function FormReview() {
  useDocumentTitle('Video form review');
  const [kind, setKind] = useState<LiftKind>('Squat');
  const [clips, setClips] = useState<Clip[]>([]);
  const urls = useRef(new Set<string>());
  const video = useRef<(HTMLVideoElement | null)[]>([]);
  const camera = useRef<HTMLVideoElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const job = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState('');
  const [message, setMessage] = useState('');
  const [recording, setRecording] = useState(false);
  const [target, setTarget] = useState(0);
  const [speed, setSpeed] = useState(1);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    const active = urls.current;
    return () => {
      alive.current = false;
      job.current?.abort();
      const rec = recorder.current;
      if (rec) {
        rec.onstop = null;
        rec.stream.getTracks().forEach((t) => t.stop());
      }
      active.forEach((u) => URL.revokeObjectURL(u));
      active.clear();
    };
  }, []);
  function replace(i: number, blob?: Blob) {
    if (clips[i]) {
      URL.revokeObjectURL(clips[i].url);
      urls.current.delete(clips[i].url);
    }
    if (blob) {
      const url = URL.createObjectURL(blob);
      urls.current.add(url);
      setClips((old) => {
        const copy = old.slice();
        copy[i] = { url };
        return copy;
      });
    } else setClips((old) => old.filter((_, n) => n !== i));
    setMessage('');
  }
  async function record(i: number) {
    let stream: MediaStream | undefined;
    setRecording(true);
    setTarget(i);
    setMessage('');
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 720 } },
        audio: false,
      });
      if (!alive.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      camera.current!.srcObject = stream;
      await camera.current!.play();
      const rec = new MediaRecorder(stream);
      const pieces: Blob[] = [];
      rec.ondataavailable = (e) => {
        if (e.data.size) pieces.push(e.data);
      };
      const timer = setTimeout(() => {
        if (rec.state === 'recording') rec.stop();
      }, 59000);
      rec.onstop = () => {
        clearTimeout(timer);
        rec.stream.getTracks().forEach((t) => t.stop());
        recorder.current = null;
        if (!alive.current) return;
        setRecording(false);
        if (pieces.length) replace(i, new Blob(pieces, { type: rec.mimeType }));
        else setMessage('Recording unavailable. Choose a saved video.');
      };
      recorder.current = rec;
      rec.start();
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      setRecording(false);
      setMessage('Camera unavailable. Choose a saved video.');
    }
  }
  async function run() {
    const controller = new AbortController();
    job.current = controller;
    setMessage('');
    setProgress('Loading pose model…');
    video.current.forEach((v) => v?.pause());
    try {
      for (const [i, c] of Array.from(clips.entries())) {
        if (c.result) continue;
        const result = await analyzeClip(c.url, kind, controller.signal, (p) =>
          setProgress('Clip ' + (i + 1) + ' · ' + p + '%'),
        );
        if (controller.signal.aborted) return;
        setClips((old) => old.map((o, n) => (n === i ? { ...o, result } : o)));
      }
    } catch (e) {
      if (!controller.signal.aborted)
        setMessage(
          e instanceof RangeError
            ? 'Choose a video between 1 and 60 seconds.'
            : 'Analysis unavailable. Check the clip format and model connection.',
        );
    } finally {
      if (job.current === controller) {
        job.current = null;
        setProgress('');
      }
    }
  }
  function play(i: number, time: number) {
    const v = video.current[i];
    if (!v) return;
    v.currentTime = time;
    v.playbackRate = speed;
    void v.play().catch(() => setMessage('Tap play on the video to start.'));
  }
  const busy = !!progress || recording;
  return (
    <main className="max-w-2xl mx-auto space-y-4 pb-10">
      <h1 className="text-large-title font-bold">Video form review</h1>
      <p className="text-subhead text-ink-2">
        Choose a side view with one person and the whole moving limb visible. Use the same angle for
        comparisons. Up to 60 seconds per clip. Videos stay on this device and are discarded when you leave.
      </p>
      <div className="flex gap-2">
        {(['Squat', 'Push-up', 'Curl'] as const).map((k) => (
          <Button
            key={k}
            disabled={busy}
            variant={k === kind ? 'primary' : 'secondary'}
            onClick={() => {
              setKind(k);
              setClips(clips.map(({ url }) => ({ url })));
            }}
          >
            {k}
          </Button>
        ))}
      </div>
      <video
        ref={camera}
        autoPlay
        muted
        playsInline
        className={recording ? 'w-full max-h-[48vh] bg-black rounded-card' : 'hidden'}
      />
      {recording && (
        <Button
          onClick={() => {
            if (recorder.current?.state === 'recording') recorder.current.stop();
          }}
        >
          Stop clip {target + 1}
        </Button>
      )}
      <div className={'grid gap-3 ' + (clips.length > 1 ? 'grid-cols-2' : 'grid-cols-1')}>
        {clips.map((c, i) => (
          <div key={c.url}>
            <video
              ref={(v) => {
                video.current[i] = v;
              }}
              muted
              playsInline
              controls
              src={c.url}
              className="w-full max-h-[45vh] bg-black rounded-card"
            />
            <button className="min-h-[44px] text-action" disabled={busy} onClick={() => replace(i)}>
              Remove clip {i + 1}
            </button>
          </div>
        ))}
      </div>
      {!busy && clips.length < 2 && (
        <section className="p-4 bg-card rounded-card space-y-3">
          <h2 className="font-semibold">{clips.length ? 'Optional comparison clip' : 'Your set'}</h2>
          <div className="flex gap-4 items-center">
            <Button onClick={() => void record(clips.length)}>Record</Button>
            <label className="text-action cursor-pointer">
              Choose video
              <input
                className="sr-only"
                type="file"
                accept="video/*"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) replace(clips.length, f);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </section>
      )}
      {clips.length > 0 && !recording && (
        <div className="flex items-center flex-wrap gap-3">
          {progress ? (
            <Button onClick={() => job.current?.abort()}>Cancel · {progress}</Button>
          ) : (
            clips.some((c) => !c.result) && <Button onClick={() => void run()}>Analyze on device</Button>
          )}
          <button
            onClick={() => clips.forEach((c, i) => play(i, c.result?.cycles[0]?.start ?? 0))}
            className="text-action min-h-[44px]"
          >
            {clips.length === 2 ? 'Play together' : 'Replay'}
          </button>
          <select
            aria-label="Playback speed"
            value={speed}
            className="bg-fill p-2 rounded-lg"
            onChange={(e) => {
              setSpeed(+e.target.value);
              video.current.forEach((v) => {
                if (v) v.playbackRate = +e.target.value;
              });
            }}
          >
            {[0.25, 0.5, 1].map((s) => (
              <option key={s} value={s}>
                {s}×
              </option>
            ))}
          </select>
        </div>
      )}
      {message && <p role="status">{message}</p>}
      {clips.map(
        (c, i) =>
          c.result && (
            <div key={c.url}>
              <h2 className="text-headline font-semibold mb-2">
                Clip {i + 1} · {kind === 'Squat' ? 'Knee' : 'Elbow'}
              </h2>
              <Metrics result={c.result} seek={(t) => play(i, t)} />
            </div>
          ),
      )}
      <p className="text-caption text-ink-2">
        Experimental 2D estimates at 8 samples per second. Times cover the tracked movement only. Minimum
        angle and left/right differences depend on viewpoint and visibility. Use video playback to check the
        estimates. These readings cannot assess injury risk or establish safe technique.
      </p>
      <HealthSources topics={['training']} />
    </main>
  );
}

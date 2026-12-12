'use client';

/**
 * Camera capture with a "ghost" of the previous progress photo overlaid on
 * the live preview, so each new photo matches the last one's pose, distance,
 * and framing. Consistent framing is what makes photo comparisons honest.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui';

interface GhostCameraCaptureProps {
  /** Signed URL of the most recent photo to align against (optional). */
  ghostUrl?: string;
  onCapture: (file: File) => void;
  onCancel: () => void;
}

export function GhostCameraCapture({ ghostUrl, onCapture, onCancel }: GhostCameraCaptureProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [ghostOpacity, setGhostOpacity] = useState(35);
  const [error, setError] = useState<string | null>(null);
  const [guide,setGuide]=useState(false);
  const [hint,setHint]=useState('');
  const [isReady, setIsReady] = useState(false);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function start() {
      setIsReady(false);
      setError(null);
      stopStream();
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode, width: { ideal: 1080 }, height: { ideal: 1440 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setIsReady(true);
      } catch (err) {
        console.error('Camera access failed:', err);
        if (!cancelled) {
          setError("Couldn't access the camera — check permissions or choose a photo instead.");
        }
      }
    }
    start();
    return () => {
      cancelled = true;
      stopStream();
    };
  }, [facingMode, stopStream]);

  // Mirror the front camera like a mirror; capture matches the preview so the
  // saved photo lines up with what the user aligned against the ghost.
  const mirrored = facingMode === 'user';

  useEffect(()=>{
    if(!guide || !isReady) return;
    const controller=new AbortController();
    const signal=controller.signal;
    async function guidePose(){
      setHint('Loading on-device guide…');
      const {createPoseDetector}=await import('@/lib/poseDetector');
      const {measureTorso}=await import('@/services/photoAlignment');
      const detector=await createPoseDetector(signal);
      if(!detector)return;
      const canvas=document.createElement('canvas');canvas.width=360;canvas.height=480;
      const ctx=canvas.getContext('2d')!;
      try{
        while(!signal.aborted){
          const v=videoRef.current;
          if(!v || !v.videoWidth)break;
          const width=Math.min(v.videoWidth,v.videoHeight*.75),height=width/.75;
          ctx.drawImage(v,(v.videoWidth-width)/2,(v.videoHeight-height)/2,width,height,0,0,360,480);
          const result=detector.detect(canvas);
          try{
            const pose=measureTorso(result.landmarks,.75);
            const x=pose && mirrored?1-pose.x:pose?.x??.5;
            setHint(!pose?'Show shoulders and hips':x<.44?'Center to the right':x>.56?'Center to the left':
              pose.length>.38?'Step back':pose.length<.24?'Move closer':Math.abs(pose.tilt)>.09?'Level your pose':
              Math.abs(pose.y-.45)>.07?'Center torso in guide':'Ready · hold this position');
          }finally{result.close();}
          await new Promise(r=>setTimeout(r,500));
        }
      }finally{detector.close();}
    }
    void guidePose().catch(()=>{if(!signal.aborted)setHint('Guide unavailable. Use the outline.');});
    return ()=>controller.abort();
  },[guide,isReady,mirrored]);

  const handleCapture = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    // The preview shows the frame as a centered 3:4 cover crop; save exactly
    // that region so the photo matches what was aligned against the ghost.
    const targetAspect = 3 / 4;
    let cropWidth = video.videoWidth;
    let cropHeight = video.videoHeight;
    if (cropWidth / cropHeight > targetAspect) {
      cropWidth = cropHeight * targetAspect;
    } else {
      cropHeight = cropWidth / targetAspect;
    }
    const cropX = (video.videoWidth - cropWidth) / 2;
    const cropY = (video.videoHeight - cropHeight) / 2;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(cropWidth);
    canvas.height = Math.round(cropHeight);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (mirrored) {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, cropX, cropY, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.92)
    );
    if (!blob) {
      setError("Couldn't capture the photo — try again.");
      return;
    }
    stopStream();
    onCapture(new File([blob], 'progress-photo.jpg', { type: 'image/jpeg' }));
  };

  const handleCancel = () => {
    stopStream();
    onCancel();
  };

  return (
    <div className="space-y-3">
      <div className="relative aspect-[3/4] rounded-lg overflow-hidden bg-black">
        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
        <video
          ref={videoRef}
          playsInline
          muted
          className="absolute inset-0 w-full h-full object-cover"
          style={mirrored ? { transform: 'scaleX(-1)' } : undefined}
        />
        {guide && isReady && <>
          <div className="absolute top-[28%] left-1/4 w-1/2 h-[34%] rounded-[40%] border-2 border-dashed border-white/80 pointer-events-none"/>
          <p className="absolute inset-x-3 bottom-3 text-center p-2 rounded-xl text-white bg-black/75 z-10">{hint}</p>
        </>}
        {ghostUrl && isReady && (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={ghostUrl}
            alt="Previous photo overlay"
            className="absolute inset-0 w-full h-full object-cover pointer-events-none"
            style={{ opacity: ghostOpacity / 100 }}
          />
        )}
        {!isReady && !error && (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="w-8 h-8 border-2 border-sep border-t-transparent rounded-full animate-spin" />
          </div>
        )}
        {error && (
          <div className="absolute inset-0 flex items-center justify-center p-6">
            <p className="text-body text-status-bad text-center">{error}</p>
          </div>
        )}
        <button
          type="button"
          onClick={() => setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))}
          className="absolute top-2 right-2 rounded-full bg-black/60 text-white p-2"
          aria-label="Flip camera"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
            />
          </svg>
        </button>
      </div>

      {isReady && <button type="button" className="text-action min-h-[44px]" aria-pressed={guide} onClick={()=>setGuide(!guide)}>{guide?'Hide pose guide':'Guide my pose on device'}</button>}
      {ghostUrl && (
        <label className="flex items-center gap-2 text-caption text-ink-2">
          <span className="w-24 shrink-0">Ghost overlay</span>
          <input
            type="range"
            min={0}
            max={70}
            value={ghostOpacity}
            onChange={(e) => setGhostOpacity(Number(e.target.value))}
            className="flex-1 accent-action"
            aria-label="Previous photo overlay opacity"
          />
        </label>
      )}
      {ghostUrl ? (
        <p className="text-caption text-ink-3">
          Line yourself up with your last photo, then capture.
        </p>
      ) : (
        <p className="text-caption text-ink-3">
          Your next photo will show here as a ghost overlay for consistent posing.
        </p>
      )}

      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={handleCancel}>
          Back
        </Button>
        <Button className="flex-1" onClick={handleCapture} disabled={!isReady}>
          Capture
        </Button>
      </div>
    </div>
  );
}

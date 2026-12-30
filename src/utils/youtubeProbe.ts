/**
 * Zero-dependency YouTube IFrame API duration probe helper.
 * Extracted to break circular imports between adminPanel, videoAndTutor, and mediaAndDictation.
 */

export function probeYouTubeVideoDuration(videoId: string, callback: (durationSec: number) => void): void {
  if (!videoId) {
    callback(0);
    return;
  }
  const win = window as unknown as {
    YT?: {
      Player?: new (
        id: string,
        opts: {
          height: string;
          width: string;
          videoId: string;
          events: {
            onReady: (ev: { target?: { getDuration?: () => number; destroy?: () => void } }) => void;
            onError: () => void;
          };
        },
      ) => unknown;
    };
  };

  const applyYtProbe = () => {
    try {
      let holder = document.getElementById('yt-duration-probe-holder');
      if (!holder) {
        holder = document.createElement('div');
        holder.id = 'yt-duration-probe-holder';
        holder.style.cssText = 'position:fixed; left:-9999px; top:-9999px; width:1px; height:1px; opacity:0; pointer-events:none;';
        document.body.appendChild(holder);
      }
      const divId = `yt-probe-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const probeEl = document.createElement('div');
      probeEl.id = divId;
      holder.appendChild(probeEl);
      const cleanupNode = () => {
        try {
          if (probeEl && probeEl.parentNode) probeEl.parentNode.removeChild(probeEl);
        } catch {
          // ignore node cleanup error
        }
      };
      if (!win.YT || !win.YT.Player) {
        cleanupNode();
        callback(0);
        return;
      }
      new win.YT.Player(divId, {
        height: '1',
        width: '1',
        videoId,
        events: {
          onReady: (ev) => {
            try {
              const dur = ev.target && typeof ev.target.getDuration === 'function' ? ev.target.getDuration() : 0;
              callback(dur || 0);
              window.setTimeout(() => {
                try {
                  ev.target?.destroy?.();
                } catch {
                  // ignore destroy error
                }
                cleanupNode();
              }, 500);
            } catch {
              cleanupNode();
              callback(0);
            }
          },
          onError: () => {
            cleanupNode();
            callback(0);
          },
        },
      });
    } catch {
      callback(0);
    }
  };

  if (win.YT && win.YT.Player) {
    applyYtProbe();
    return;
  }

  if (!document.getElementById('yt-iframe-api-script')) {
    const tag = document.createElement('script');
    tag.id = 'yt-iframe-api-script';
    tag.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(tag);
  }
  let checks = 0;
  const waitInt = window.setInterval(() => {
    checks += 1;
    if (win.YT && win.YT.Player) {
      window.clearInterval(waitInt);
      applyYtProbe();
    } else if (checks > 20) {
      window.clearInterval(waitInt);
      callback(0);
    }
  }, 250);
}

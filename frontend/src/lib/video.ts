export function startVideo(player: HTMLVideoElement, muted: boolean, onSilenced: () => void) {
  if (player.muted !== muted) player.muted = muted;
  if (!player.paused) return;
  player.play().catch((error: DOMException) => {
    if (error.name !== 'NotAllowedError' || player.muted) return;
    player.muted = true;
    onSilenced();
    player.play().catch(() => undefined);
  });
}

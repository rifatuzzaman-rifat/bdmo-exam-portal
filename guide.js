// The guide videos. Nothing is downloaded until somebody opens one, and it stops when it is closed.
for (const box of document.querySelectorAll('.guide')) {
  const video = box.querySelector('video'), bad = box.querySelector('.bad');
  video.addEventListener('error', () => { bad.hidden = false; });
  video.addEventListener('playing', () => { bad.hidden = true; });
  box.addEventListener('toggle', () => {
    if (!box.open) return video.pause();
    bad.hidden = true;
    if (video.error) video.load(); // try again after a lost connection
    video.play().catch(() => {}); // a phone that refuses still shows the play button
  });
}

if (window.location.hostname.endsWith('.netlify.app')) {
  const interval = setInterval(() => {
    document.getElementById('nl-badge-frame')?.remove();
  }, 500);

  setTimeout(() => {
    clearInterval(interval);
  }, 20000);
}
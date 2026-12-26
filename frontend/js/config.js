// Set this to your Render URL (no trailing slash). The GitHub Actions workflow can overwrite it.
window.MEGA_CONFIG = {
  API_BASE_URL: ['localhost', '127.0.0.1'].includes(location.hostname)
    ? 'http://localhost:3000'
    : 'https://YOUR-SERVICE.onrender.com',
};

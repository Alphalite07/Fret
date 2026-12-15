const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fretlabDesktop', {
  hasYtDlp: () => ipcRenderer.invoke('fretlab:has-ytdlp'),
  fetchYoutubeAudio: (url) => ipcRenderer.invoke('fretlab:fetch-youtube-audio', url),
});

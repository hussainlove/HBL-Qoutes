const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('kitabDesktop', {
  isDesktop: true,
  platform: process.platform,
});

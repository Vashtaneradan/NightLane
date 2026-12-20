import { createApp } from 'vue';
import App from './App.vue';
import { sound } from './audio/engine.ts';
import { blockZoom } from './noZoom.ts';
import './style.css';

// Sound starts at the first tap anywhere (KONZEPT.md, section 9), menu buttons click.
sound.install();
blockZoom();

createApp(App).mount('#app');

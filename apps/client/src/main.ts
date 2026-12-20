import { createApp } from 'vue';
import App from './App.vue';
import { sound } from './audio/engine.ts';
import './style.css';

// Sound starts at the first tap anywhere (KONZEPT.md, section 9), menu buttons click.
sound.install();

createApp(App).mount('#app');

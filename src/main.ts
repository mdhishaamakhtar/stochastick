import { mount } from 'svelte';
import './app.css';
import App from './App.svelte';
import { initStage } from './lib/stage.ts';

initStage();
mount(App, { target: document.getElementById('app')! });

// El polyfill del atributo `switch` no publica tipos: solo se importa por su efecto (Interruptor).
declare module 'input-switch-polyfill';

// TS 6 exige tipos también para los imports solo por efecto (TS2882 en `import './globals.css'`);
// el CSS lo resuelve el bundler de Next. Preventivo: el repo sigue en TS 5.7 (auditoría B-10).
declare module '*.css';

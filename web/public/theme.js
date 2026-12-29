// Тема применяется до отрисовки, чтобы не было вспышки. Отдельный файл — чтобы CSP не разрешала встроенные скрипты.
try{var t=localStorage.getItem('gym4:theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}

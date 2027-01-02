# Сторонние компоненты

- Для эффекта Fun использованы предоставленные пользователем GIF `explode.gif` и звук BluePrismatic — Roblox Explosion Sound Effect (`scene/explode.mp3`). Для Windows подготовлена копия `scene/explode.wav` в формате PCM без тишины в начале и конце.

- OpenCV 4.11.0, профиль лица David Bradley, Princeton University. В `scene/lib/profile.bin` упакованы параметры локального `haarcascade_profileface.xml`. Уведомление и лицензия в [OpenCV-profile.txt](OpenCV-profile.txt). Скрипт `source/pack-profile.py` воспроизводит упаковку. Python и OpenCV не нужны для запуска обоев.

- [Microsoft.Web.WebView2 1.0.3405.78](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3405.78) — Microsoft Corporation. См. WebView2.txt и WebView2-Notice.txt.
- [Three.js 0.160.1](https://www.npmjs.com/package/three/v/0.160.1) и SimplexNoise из того же пакета. Лицензия MIT в Three.txt.
- [MediaPipe Tasks Vision 0.10.22-rc.20250304](https://www.npmjs.com/package/@mediapipe/tasks-vision/v/0.10.22-rc.20250304) — Google. JavaScript и WebAssembly. Файл vision_bundle.mjs назван vision.js. Лицензия Apache 2.0 в MediaPipe.txt.
- [Face Landmarker, float16, версия 1](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task) — модель [Google MediaPipe Face Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker?tab=Web). В комплекте она называется face_landmarker.task.

В приложении используется [сопоставление локальной папки с виртуальным узлом WebView2](https://learn.microsoft.com/microsoft-edge/webview2/concepts/working-with-local-content). При размещении окна учитываются [различия в иерархии окон рабочего стола Windows](https://github.com/rocksdanister/lively/discussions/3004).

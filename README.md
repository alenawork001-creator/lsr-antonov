# ANTONOV недвижимость — квартиры ЛСР для агентов

Копия сайта «Простор» с логотипом ANTONOV. Данные — из фида https://xml.jcat.ru/f/cian/cbf6e284/6a54c6ece4761/

| Файл | Что это |
|---|---|
| `index.html` | сам сайт (настройки агентства — блок `CONFIG` в начале скрипта: скидки, рассрочки, менеджеры, ипотека) |
| `share.js` | PDF-предложение и сторис 9:16 |
| `logo.svg` / `logo-dark.svg` | логотип для тёмного фона (сайт) и для светлого (PDF, сторис) |
| `build_flats.py` | собирает `flats.json` из фида, ведёт брони (пропавшие из фида квартиры висят «под бронью» 10 дней) |
| `.github/workflows/update-flats.yml` | GitHub Actions: обновляет `flats.json` каждые 15 минут |

## Запуск на GitHub Pages
1. Создать репозиторий, загрузить все файлы этой папки (вместе с `.github`).
2. Settings → Pages → Deploy from branch → `main` / root.
3. Settings → Actions → General → Workflow permissions → «Read and write».

## Проверить у себя
```
python3 build_flats.py
python3 -m http.server 8000
```
и открыть http://localhost:8000

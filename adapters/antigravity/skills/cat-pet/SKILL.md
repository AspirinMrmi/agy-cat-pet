---
name: cat-pet
description: Launch, stop, switch species, reposition, or test actions on the AGY Cat Pet floating macOS overlay. Use when the user asks to control their desktop pet.
---

# Cat Pet

Controls the AGY Cat Pet native macOS floating overlay (`bin/agy-cat-pet`).

## Commands

- **Launch:**
  ```bash
  nohup ~/.gemini/config/plugins/cat-pet/bin/agy-cat-pet >/dev/null 2>&1 &
  ```
- **Stop:**
  ```bash
  pkill -x agy-cat-pet
  ```
- **Switch species live** (`black`, `orange`, `dog`, `pug`, `dachshund`, `hamster`, `rabbit`):
  ```bash
  python3 ~/.gemini/config/plugins/cat-pet/hooks/pet_bridge.py <<< '{"coat":"pug","action":"meow","label":"Pug"}'
  ```
- **Trigger any of the 11 actions** (`walk`, `pawLeft`, `pawRight`, `pawBoth`, `stretch`, `loading`, `roll`, `meow`, `purr360`, `spinFall`, `sleep`):
  ```bash
  python3 ~/.gemini/config/plugins/cat-pet/hooks/pet_bridge.py <<< '{"action":"purr360","label":"Purr!"}'
  ```

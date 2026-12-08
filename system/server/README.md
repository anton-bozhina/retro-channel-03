# Serve Retro Channel 03

[English](#english) · [Русский](#русский)

## English

Opening `index.html` from disk displays the saved catalog when `local/catalog.js` exists. A web server activates the live catalog and lets the browser load games and their emulator. The live catalog uses JSON directory listings. The player loads its files from the same address as the catalog. Use localhost for access from one computer, or HTTPS for access from other devices.

The library root is the folder that contains `index.html`, `library/`, and `system/`.

### Standard Nginx

This setup requires an existing Nginx installation. It serves the library on the current computer without Docker or a proxy manager.

1. Copy [common.conf](common.conf) and [routes.conf](routes.conf) to the Nginx configuration directory. On Linux with `/etc/nginx`, name them `retro-common.conf` and `retro-routes.conf`. Keep these fragments outside `conf.d/` so Nginx only loads them inside the library's `server` block.
2. In `retro-common.conf`, set `root` to the absolute path to the library folder. For example, `root "/srv/media/Retro Channel 03";`. The Nginx worker must be able to traverse the folder and read the game files.
3. Save the following as `/etc/nginx/conf.d/retro-channel-03.conf` if your Nginx loads that directory. Otherwise, add this `server` block inside the `http` section of its main configuration. Adjust the include paths if Nginx is installed elsewhere.

   ```nginx
   server {
       listen 127.0.0.1:8080;
       server_name localhost;

       include /etc/nginx/retro-common.conf;
       include /etc/nginx/retro-routes.conf;
       location / { return 404; }
   }
   ```

4. Run `sudo nginx -t` and then `sudo nginx -s reload` for an already running Nginx. Open `http://127.0.0.1:8080/`.

For access from the network, use the same includes on the server's HTTPS virtual host and configure its hostname, certificate, and access restrictions. The example above listens only on the local computer.

### Docker on one computer

This setup runs the included Nginx configuration in Docker. It requires Docker Engine or Docker Desktop and a macOS, Linux, or WSL shell.

1. Copy [.env.example](.env.example) to `local/server.env` at the library root. Set `RETRO_ROOT` to the absolute host path to the library. Keep the image value from the example.
2. Run the following from `system/server/`.

   ```sh
   . ../../local/server.env
   docker run --rm -p 127.0.0.1:8080:80 \
     --mount "type=bind,source=$RETRO_ROOT,target=/srv/retro,readonly" \
     "$RETRO_NGINX_IMAGE" nginx -g 'daemon off;' -c /srv/retro/system/server/nginx.conf
   ```

3. Open `http://127.0.0.1:8080/`. Docker may pull the image on the first run. Stop it with Ctrl+C.

### Nginx Proxy Manager

Nginx Proxy Manager (NPM) is a web interface for configuring reverse proxies, certificates, and access rules. There are two deployment methods.

**With Docker Compose.** Use this method to apply the **Access List** selected in the NPM interface. Both containers must run on the same Docker host and share an existing Docker network.

1. Copy [.env.example](.env.example) to `local/server.env` at the library root. Set `RETRO_ROOT` to the host path to the library and `NPM_NETWORK` to the network NPM uses. `docker network ls` lists network names. Check that the NPM container is attached to the selected network.
2. Run `docker compose --env-file ../../local/server.env config`, then `docker compose --env-file ../../local/server.env up -d` from `system/server/`.
3. In **Hosts → Proxy Hosts**, add an entry for the library's hostname. Set **Scheme** to `http`, **Forward Hostname / IP** to `retro-static`, and **Forward Port** to `80`. Select the access list and SSL certificate for this hostname. Leave **Cache Assets** disabled. The **Advanced** field stays empty in this setup.

**Directly in the NPM container.** Add a read-only mount from the host library folder to `/srv/retro` in the NPM container. Copy [access.conf.example](access.conf.example) to `local/nginx/access.conf` and add each allowed client address or range above `deny all;`. Add a Proxy Host for the library hostname. Set the form's upstream to `http://127.0.0.1:9`, keep **Custom Locations** empty, and paste [npm.conf](npm.conf) into **Advanced**. These routes serve files directly and apply the rules in `access.conf`. Select an SSL certificate for the hostname. Use the Compose method above for a Proxy Host Access List with Basic Auth or other rules managed in the interface.

For either method, point the library hostname to NPM through DNS and open the HTTPS address.

### Check the result

| URL or action | Expected result |
| --- | --- |
| `/` | Catalog status **Online** |
| `/library/` | JSON list of platform folders |
| `/sw.js` | JavaScript for offline play |
| `/local/catalog.js` | Compact index when it has been generated |
| `/local/nginx/access.conf` | HTTP 404 for a client allowed to open the catalog |
| **Play** on a supported game | Emulator starts after [manual installation](../../README.md#activate-the-browser-player) |

For a live catalog, `/library/` must return JSON and `catalog.mode` must allow live listings. A 403 suggests checking permissions or access rules. A 502 in NPM suggests checking the upstream address and shared Docker network.

---

## Русский

[English](#english)

При открытии `index.html` с диска браузер показывает сохранённый снимок, если есть `local/catalog.js`. Веб-сервер активирует живой каталог и даёт браузеру доступ к файлам игр и эмулятора. Для живого каталога сервер отдаёт список папок в JSON. Для доступа с одного компьютера достаточно локального адреса. Для доступа с других устройств рекомендуется HTTPS.

Корень библиотеки — папка, в которой лежат `index.html`, `library/` и `system/`.

### Обычный Nginx

Этот вариант подходит для уже установленного Nginx. Библиотека открывается на текущем компьютере без Docker и панели управления прокси.

1. Скопируйте [common.conf](common.conf) и [routes.conf](routes.conf) в каталог настроек Nginx. Для Linux с каталогом `/etc/nginx` сохраните их как `retro-common.conf` и `retro-routes.conf`. Храните эти фрагменты вне `conf.d/`, чтобы они подключались только внутри блока `server` библиотеки.
2. В `retro-common.conf` укажите абсолютный путь к библиотеке в директиве `root`. Например, `root "/srv/media/Retro Channel 03";`. Пользователь, от которого работает Nginx, должен иметь доступ к папкам и файлам на чтение.
3. Сохраните следующий блок как `/etc/nginx/conf.d/retro-channel-03.conf`, если Nginx читает конфиги из этой папки. В остальных случаях добавьте блок `server` внутрь раздела `http` основного конфига. При необходимости укажите другие пути к двум скопированным файлам.

   ```nginx
   server {
       listen 127.0.0.1:8080;
       server_name localhost;

       include /etc/nginx/retro-common.conf;
       include /etc/nginx/retro-routes.conf;
       location / { return 404; }
   }
   ```

4. Проверьте настройки командой `sudo nginx -t`. Для уже запущенного Nginx примените их командой `sudo nginx -s reload`. Откройте `http://127.0.0.1:8080/`.

Для доступа по сети подключите те же файлы в HTTPS-блоке библиотеки и настройте домен, сертификат и правила доступа. Конфигурация из примера принимает подключения только с текущего компьютера.

### Docker на одном компьютере

Для этого варианта нужен Docker Engine или Docker Desktop и терминал macOS, Linux или WSL.

1. Скопируйте [.env.example](.env.example) в `local/server.env` от корня библиотеки. Укажите абсолютный путь к корню библиотеки в `RETRO_ROOT`. Значение образа оставьте из примера.
2. Выполните из `system/server/`.

   ```sh
   . ../../local/server.env
   docker run --rm -p 127.0.0.1:8080:80 \
     --mount "type=bind,source=$RETRO_ROOT,target=/srv/retro,readonly" \
     "$RETRO_NGINX_IMAGE" nginx -g 'daemon off;' -c /srv/retro/system/server/nginx.conf
   ```

3. Откройте `http://127.0.0.1:8080/`. При первом запуске Docker может скачать образ. Ctrl+C останавливает контейнер.

### Nginx Proxy Manager

Nginx Proxy Manager (NPM) — веб-панель для настройки прокси, сертификатов и правил доступа. Подключить библиотеку можно двумя способами.

**Через Docker Compose.** Этот способ подходит, если правила доступа заданы в поле **Access List** карточки прокси. Оба контейнера должны быть на одном Docker-хосте и в общей существующей сети.

1. Скопируйте [.env.example](.env.example) в `local/server.env` от корня библиотеки. В `RETRO_ROOT` укажите путь к библиотеке на хосте, а в `NPM_NETWORK` — имя сети NPM. Имена можно посмотреть через `docker network ls`. Убедитесь, что NPM подключён к нужной сети.
2. В `system/server/` выполните `docker compose --env-file ../../local/server.env config`, затем `docker compose --env-file ../../local/server.env up -d`.
3. В панели NPM откройте **Hosts → Proxy Hosts** и добавьте запись для домена библиотеки. В поле **Scheme** укажите `http`, в **Forward Hostname / IP** — `retro-static`, в **Forward Port** — `80`. Выберите **Access List** и сертификат во вкладке **SSL**. Оставьте **Cache Assets** выключенным. Для этой схемы вкладка **Advanced** остаётся пустой.

**Напрямую из контейнера NPM.** Подключите папку библиотеки в контейнер как `/srv/retro` только для чтения. Скопируйте [access.conf.example](access.conf.example) в `local/nginx/access.conf` и добавьте разрешённые адреса или сети перед `deny all;`. Добавьте запись Proxy Host для адреса библиотеки. В полях формы укажите `http`, `127.0.0.1` и порт `9`. Оставьте **Custom Locations** пустым, а в **Advanced** вставьте содержимое [npm.conf](npm.conf). При такой раздаче используются правила из `access.conf`. Выберите SSL-сертификат. Для Basic Auth или других правил, заданных через **Access List** в карточке, подходит вариант с Compose.

В обоих случаях направьте домен на NPM через DNS и откройте HTTPS-адрес библиотеки.

### Проверка подключения

| Адрес или действие | Ожидаемый результат |
| --- | --- |
| `/` | Каталог и статус **На связи** |
| `/library/` | JSON-список папок платформ |
| `/sw.js` | JavaScript для работы без сети |
| `/local/catalog.js` | Компактный индекс, если он собран |
| `/local/nginx/access.conf` | HTTP 404 с устройства, которому разрешён доступ к каталогу |
| **Играть** на поддерживаемой карточке | Запуск эмулятора после [ручной установки](../../README.md#активировать-библиотеку-и-запуск-игр) |

Живой каталог доступен, когда `/library/` отдаёт JSON и выбран режим каталога, поддерживающий живое чтение. При 403 проверьте права чтения и правила доступа. При 502 в NPM проверьте адрес контейнера и общую Docker-сеть.

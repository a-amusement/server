# a-amusement server

The PHP + PostgreSQL server for a-amusement.

## Requirements

* A Linux web host with PHP 8.1 or newer (the `pdo_pgsql` and `fileinfo` extensions must be on)
* PostgreSQL 13 or newer
* A web server that runs PHP (Apache, nginx + php-fpm, or the PHP built-in server)

Uploads are limited twice: by the app (`app.upload_max_bytes`, 5 MB by default) and by PHP.
Set the PHP limits above the app limit, for example in `php.ini`:

    upload_max_filesize = 6M
    post_max_size = 12M

When a file is too large, the app shows the smaller of the two limits.

Also set `display_errors = Off` (and `log_errors = On`). PHP prints a warning when a request body
is over `post_max_size`, and that warning would land in the page or in the JSON reply.

## 1. Get the files

Put the project files on the server, for example in `/var/www/a-amusement`, and point the web
server document root at that folder (the folder that holds `index.php`).

Set the owner and the permissions:

    chown -R www-data:www-data /var/www/a-amusement
    find /var/www/a-amusement -type d -exec chmod 755 {} \;
    find /var/www/a-amusement -type f -exec chmod 644 {} \;

The web server must be able to write to `uploads/` (post images and avatars):

    mkdir -p /var/www/a-amusement/uploads
    chown -R www-data:www-data /var/www/a-amusement/uploads

## 2. Create the database

    sudo -u postgres psql
    CREATE DATABASE aamusement;
    CREATE USER aamusement_user WITH ENCRYPTED PASSWORD 'choose-a-strong-password';
    GRANT ALL PRIVILEGES ON DATABASE aamusement TO aamusement_user;
    \c aamusement
    GRANT ALL ON SCHEMA public TO aamusement_user;
    \q

## 3. Configure the connection

    cp config.example.php config.php

Edit `config.php` and set `host`, `port`, `name`, `user` and `password`.
Do not commit `config.php`: it is in `.gitignore` because it holds the password.

## 4. Create the tables

Run the setup script once, from the command line:

    php setup.php

Then delete it, because it is not needed after the first run:

    rm setup.php

If you cannot use the command line, you can open `/setup.php` once in the browser. It refuses to
run again after the first account exists.

## 5. Create the first administrator

1. Register a normal account at `/register.php`.
2. Make it an administrator in psql:

       UPDATE users SET role = 'admin' WHERE username = 'your-username';

Every new account starts as `user`, so nobody can give themselves admin rights.

## Local development

    php -S localhost:8000

Then open <http://localhost:8000>.

## Pages and endpoints

| Path | What it does |
| --- | --- |
| `/` | Landing page |
| `/about` | About page |
| `/home` | Feed (needs login) |
| `/login.php`, `/register.php`, `/logout.php` | Accounts |
| `/profile.php?u=name` | A user profile |
| `/settings.php` | Profile, avatar and theme settings |
| `/admin.php` | Roles and moderation (admin only) |
| `/api/*.php` | JSON endpoints used by the browser |

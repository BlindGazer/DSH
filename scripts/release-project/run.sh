set -euo pipefail
case "$1" in
  fetch)
    # До отключения сети не извлекаем рабочее дерево и не читаем настройки проекта.
    git init -q --template= project
    if [[ "$3" == refs/heads/main ]]; then
      git -C project fetch -q --no-tags "https://github.com/$2.git" refs/heads/main
      git -C project merge-base --is-ancestor "$4" FETCH_HEAD
    else
      git -C project fetch -q --no-tags --depth=1 "https://github.com/$2.git" "$3"
      test "$(git -C project rev-parse FETCH_HEAD)" = "$4"
    fi
    git -C project cat-file blob "$4:pnpm-lock.yaml" > lock
    mkdir registry
    cd registry
    node --input-type=module-typescript - registry
    pnpm_config_ignore_scripts=true pnpm_config_trust_lockfile=false pnpm fetch --ignore-pnpmfile --store-dir /home/node/store
    ;;
  export)
    # Только после остановки сборки, с томом проекта только для чтения.
    test ! -L project && test ! -L project/packages || exit 1
    cd project
    for package in packages/dsh-*; do
      dir="$package/lib"
      test ! -L "$package" && test -d "$dir" && test ! -L "$dir" || exit 1
      # Копирование могло бы скрыть жёсткую ссылку. Запрещаем её ещё в исходном томе.
      invalid=$(find "$dir" ! -type d ! \( -type f -links 1 \) -printf x -quit)
      test -z "$invalid"
      cp -R --no-dereference --parents "$dir" /result
    done
    ;;
  check|build|test|verify)
    cd project
    git checkout -q --detach "$2"
    test "$(git rev-parse HEAD)" = "$2"
    # Политики для зафиксированных зависимостей уже проверены при fetch. Повторная
    # проверка требует сетевых метаданных, которые pnpm сохраняет не для всех пакетов.
    test -f pnpm-lock.yaml && test ! -L pnpm-lock.yaml && cmp ../lock pnpm-lock.yaml || exit 1
    pnpm install --offline --frozen-lockfile --trust-lockfile --store-dir /home/node/store
    if [[ "$1" == test || "$1" == verify ]]; then
      # Не смешиваем файлы из ветки или установки с переданной сборкой.
      for package in packages/dsh-*; do
        test ! -e "$package/lib" && test ! -L "$package/lib" || exit 1
        test -d "/input/${package#packages/}/lib" || exit 1
      done
      cp -R /input/. packages/
    fi
    case "$1" in
      check)
        node scripts/check.ts --source-only
        pnpm typecheck
        pnpm lint
        pnpm verify:code-sharing
        ;;
      build) pnpm build ;;
      test) pnpm test ;;
      verify)
        pnpm -r run verify
        pnpm verify:tree-shaking
        node scripts/verify-release-content.ts
        ;;
    esac
    ;;
  *) exit 1 ;;
esac

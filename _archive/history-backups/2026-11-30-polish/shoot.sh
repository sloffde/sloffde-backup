#!/bin/sh
E="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
B="file:///C:/Users/zhn08/WorkBuddy/2026-11-29-12-56-22/study-resources/backups/2026-11-30-polish/preview.html"
D="C:/Users/zhn08/WorkBuddy/2026-11-29-12-56-22/study-resources/backups/2026-11-30-polish/shots"
shot () {
  "$E" --headless=new --disable-gpu --hide-scrollbars --window-size=$2 --virtual-time-budget=3200 --screenshot="$D\\$1.png" "$B$3" >/dev/null 2>&1
}
shot after-home      1280,900   ""
shot after-papers    1280,760   "?view=papers"
shot after-admin     1280,900   "?view=admin&admin=1"
shot after-links     1280,900   "?view=admin&linksadmin=1"
shot after-more      1280,320   "?view=papers&more=1"
shot after-rowpop    1280,900   "?view=admin&admin=1&rowpop=1"
shot after-search    1280,760   "?kw=%E8%A7%A3%E5%89%96"
shot after-form      1280,900   "?view=papers&form=1"
echo ok

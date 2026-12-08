# 发版清单（每次更新照着做一遍）

1. **改版本号（三处，必须一致）**
   - `package.json` → `version`
   - `android/app/build.gradle` → `versionName` + `versionCode + 1`
   - `src/lib/update.js` → `APP_VERSION`

2. **写更新公告（两处）**
   - `src/lib/update.js` 的 `RELEASES` 数组最前面加一条 `{ version, title, date, items }` → App 启动时自动弹窗，看过的版本不会重复弹。
   - `announcements.json` 最前面加一条 `{ id, title, body, url, kind: "update" }` → 后台系统通知 + App 内公告卡片（有网时会自己拉，6 小时一轮）。

3. **构建**
   ```bash
   sh scripts/build-apk.sh        # 产物 apk/DeepSleep-debug.apk
   cp apk/DeepSleep-debug.apk apk/DeepSleep-<版本>.apk
   cp apk/DeepSleep-<版本>.apk /root/手机存储/Download/DeepSleep-<版本>.apk
   ```

4. **提交并推送**
   ```bash
   git add -A && git commit -m "feat(<版本>): ..."
   git push origin main
   ```

5. **建 Release 并传 APK**（用 token，别写进仓库）
   ```bash
   export GH_TOKEN=...
   curl -s -X POST https://api.github.com/repos/Lilith610/DeepSleep/releases \
     -H "Authorization: Bearer $GH_TOKEN" \
     -d '{"tag_name":"v<版本>","name":"DeepSleep <版本>","body":"更新说明"}'
   # upload_url 用返回里的值，去掉 {?name,label}
   curl -X POST "<upload_url>?name=DeepSleep-<版本>.apk" \
     -H "Authorization: Bearer $GH_TOKEN" \
     -H "Content-Type: application/vnd.android.package-archive" \
     --data-binary @apk/DeepSleep-<版本>.apk
   ```
   `announcements.json` 里的 url 要指向这个下载地址：
   `https://github.com/Lilith610/DeepSleep/releases/download/v<版本>/DeepSleep-<版本>.apk`

6. **发群通知**
   - 在官方群（657052934）里让群友 @ 一下机器人，或直接贴一句「更新了」触发被动会话，然后再发公告——
     QQ 主动消息有配额，配额用完/没有被动窗口时整条会失败，这不是接口坏了。

> 备注：App 内的更新公告完全离线可用（跟着 APK 走），所以即使 QQ 群通知被限流，
> 用户打开 App 也一定会看到这一版的更新内容。

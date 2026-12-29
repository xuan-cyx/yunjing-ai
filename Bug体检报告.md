# 橙AIper 代码体检报告

扫描范围：`源码\src\core\*.js`（40 个）+ `源码\src\renderer\*.html|js|css`（33 个）全部通读，并实机跑了两次采样（你当前的配置：10 张卡打开、fontScale 160%、gradient 风格、只浮在 PS 之上=开）。
行号均指 `源码\src\...`，改完双击 `一键应用修改.bat` 即生效。

## 总览（按你点名的四类）

| # | 等级 | 问题 | 一句话位置 |
|---|---|---|---|
| A1 | **严重** | **收纳后退出 = 位置记忆被改写成球心，重开全叠在球上** | windows.js:1528 / 1074 / 991 |
| A2 | 中 | 关窗方式不同 → 重开位置规则不一样（气泡收回跟随控制台，点 × 不跟随） | windows.js:1327 / 1385 |
| A3 | 中 | 跟随控制台重开时的夹取太松：卡可以只露 80×50 像素在屏幕边上 | windows.js:1336 |
| B1 | 中 | 每点一次"生成"都强制弹出生图进度卡（关掉也会再弹） | ai-gen.html:653 |
| B2 | 中 | 伴生卡：开生图模式→提示词卡跟着弹；开提示词库→甄选跟着弹（你的配置里从没点过 ×，所以关不掉） | modules.json + windows.js:1110 |
| B3 | 中 | 左键单击小球 = 全体卡片收纳/释放；且点一下球/卡 → 全部卡片临时压到浏览器上面直到你点别的程序 | ball.html:232 + fgwatch.js:67 |
| B4 | 低 | 每次批次结束自动全音量放提示音（你这套配置 sound 没关，文件"不是哥们儿.mp3"，音量 100） | ai-gen.html:666 / 680 |
| C1 | 中 | **只有右下角能缩放；左上/右上/左下三个角是空洞，拖那会变成拖整张卡** | theme.css:701-738 + glass.js:636 |
| C2 | 中 | 右下角等比缩放只算水平位移 dx，竖直拖不动、斜拖比例不对 | windows.js:590 |
| C3 | 中 | 拉边（自由拉伸）只吸别的卡，不吸屏幕边 | windows.js:632-652 |
| C4 | 低 | 拖动吸附的"屏幕边"写死主屏（你单屏无影响，外接副屏就不吸副屏边了） | windows.js:770 |
| D1 | 中 | 空闲耗电：15 进程，空转吃 0.24 个核（GPU 进程 18% + 12 个渲染进程 5.6%），私有内存 662MB | 实测 |
| D2 | 中 | 拖动/缩放主循环 8ms 一帧（125Hz），每帧遍历全部可见窗口 + 重复 setBounds，弱 CPU 上会掉帧 | windows.js:870 / 571 |
| D3 | 中 | 拖动吸附没有粘滞/滞回：两个候选靠近时会在 1px 内来回抖（拉伸吸附有，拖动没有） | windows.js:757-788 |

实测数据（你本机，空闲 12 秒采样）：进程 15 个；browser-main 0.7%、gpu-process 18.2%、renderer×12 共 5.6%、utility 0% ≈ 单核 22-24%；总工作集 1421MB、私有内存 662MB；启动时日志出现 11 条 `[sizeguard] 未授权尺寸变化 204x210→206x212 已压回`。

---

## A. 位置记忆不明确

### A1（严重）收纳→退出→重开，全卡位置记忆被改成球心
- `gatherAll()` 的 `animateSpiral()` 每 8ms 对**可见**窗口 `setPosition()` 螺旋飞向球心（windows.js:1518-1533），落点后才 `hide()`（1702-1705）。
- 每张卡的 `win.on('moved')`（1074-1084）和控制台的 `hubWin.on('moved')`（991-995）只要窗口可见就把坐标写进 `config.cards[id].x/y`、`config.hubPos` 并 `saveConfig()`。
- `saveConfig` 是 400ms 防抖，动画 340ms 一结束刚好落盘 → **磁盘上存的就是球心坐标**；`before-quit` 只写盘不还原（state.js:515）。
- 结果：点球收起卡片 → 直接退程序 → 下次启动 `index.js` 把标记 `open=true` 的卡全开在球心，10 张卡叠成一坨（这也是"甄选突然跳出来"类投诉的同源逻辑）。
- 建议修法（二选一）：
  1. `animateSpiral`/`releaseAll` 等程序化动画期间给窗口挂 `w._silentMove = true`，`moved` 回调里见到就不写 config；或
  2. `gatherAll` 把 `items[].x/y` 快照在隐藏后写回 `config.cards[id]`（和 `ungather()` 对称），`hubPos` 同理。

### A2 关卡的两种方式，重开位置规则不一致
- 点气泡「收回」：记 `config.cards[id].hubAt = hubPos`，重开时 `hubFollowPos()` 按控制台移动量平移（1327-1341、1363）。
- 点卡片右上角 ×（`close-self`，1385-1395）：只记 `cardClosedByUser=true`，**不记 `hubAt`**；重开走 1379 分支 `hubFollowPos` 读到的 hubAt 是旧的/空 → 回原位。
- 同样是"关掉再开"，一种跟控制台走、一种不跟 → 用户感知就是"位置记忆不明确"。建议 `close-self` 也写 `hubAt`。

### A3 跟随控制台的夹取太松（边角露不出来的来源之一）
- windows.js:1336-1337：`nx` 允许到 `wa.x - 40 ~ wa.x + wa.width - 80`，`ny` 允许到 `wa.y - 10 ~ wa.y + wa.height - 60`。卡片重开后可以只剩 80×50 像素在屏内，看起来像"卡消失了/跑到边角里"。
- 建议改成和 `clampToWork` 同款：至少留 `min(宽, 120)×40` 标题栏在屏内，且左上角夹进工作区。

### A4（低，多屏才触发）默认位置与缩放上限写死主屏
- openCard 默认居中用 `workAreaSize` 而非 `workArea`（1048、1052）→ 主屏原点不在 (0,0) 时默认位置算错（现在会被 clampToWork 兜住）。
- `zoomMaxOf()` 用主屏 workArea（531），副屏更小时可放大到超过副屏。

---

## B. 总是弹无关紧要的东西 / 抢镜

### B1 每次生成都强制弹进度卡
- `ai-gen.html:653`：`__getGenPayload()` 里 `window.orange.showCard('progress')` 无条件执行；`gen.js:158` 每次总控▶生成都会向武装卡片取 payload → 每次生成都弹。
- `show-card`（windows.js:1304-1314）既不尊重 `cardClosedByUser`，新窗口还走 `openCard(id)` 不带 `byUser` → 写成 `open:true` 落盘，从此每次开机都开。
- 进度卡本身需要的话无可厚非，但用户点 × 关过之后仍被强拉 = "总是弹"。建议 `show-card` 前查 `cardClosedByUser[id]` 直接 return。

### B2 伴生卡（modules.json companions）
- `ai-gen → prompt-box`、`prompts → fav`（modules.json）。`openCard` 末尾（1110-1113）只要不是 `cardClosedByUser` 就 `openCard(cid)` 新建并写 `open:true`。
- 你的 `orange-config.json` 里 `cardClosedByUser` 是 **null**（说明你从没点过 ×），所以两对伴生都处于"一开就带出"状态；而且开机 `index.js` 按 open 清单逐个 openCard 时还会再触发一遍伴生。

### B3 小球单击 = 全体卡牌收纳/释放；点一下橙子任何窗口 = 全部卡牌压过浏览器
- ball.html:191-238：左键短按固定触发 `ballGather()`（收纳/释放全部），没有防误触确认。
- 哪怕只是收纳，退出就触发 A1（下次全在球心弹出）——**"点一下球→满屏卡"的链条**。
- fgwatch.js:67-71：点橙子自己的任何窗口（含球）→ `state.override = true` → 全部卡片 `setAlwaysOnTop(true,'screen-saver')` 压到浏览器/其他程序上面，直到你**用鼠标点**进别的程序才解除（纯键盘 Alt+Tab 时靠 `onForeground` 兜底解除，但鼠标点任务栏/切回浏览器前一直挡着）。用户体感="卡牌老是弹到最前挡浏览器"。
- 建议：override 只在点"卡牌类窗口"时生效，点球/控制台不触发；或加 3 秒后自动评估一次前台。

### B4 批次结束全音量提示音
- `ai-gen.html:666` 监听 `onBilling`（批末必发）→ `playChime()`；`soundOn = cfg.gen.sound !== false`（680，默认开），你的配置没有 `sound` 字段 → 开；`soundFile="不是哥们儿.mp3"`、`soundVol=100`（100%）。
- 每次生图结束都会全音量响一声；不想要就在 `setConfig({gen:{sound:false}})` 或设置卡里关。

### B5 其它把藏着的卡拉出来的入口（按设计，但都属于"会自己弹"）
- progress.html:271 点进度卡上的提示词文字 → `showCard('prompt-box')` 强制把提示词卡弹出来；chat.html:493「贴回生成」同理。
- `openCard` 已有窗口路径 `show(); focus();`（1042）——这里 `focus()` 对 `focusable:false` 的窗口没实际意义，可忽略。

---

## C. 边边角角处理不好

### C1 只有右下角有缩放柄，另外三个角是空洞
- theme.css:701-707：`.lg-grip` 只有 `right:0; bottom:0; 40×40` 一个。
- `.lg-edge` 四边都避开角落 40px（724-727：right/top:40..bottom:40 等）。
- → 左上 40×40、右上 40×40、左下 40×40 三个角：既不是 `.lg-grip` 也不在 `.lg-edge` 里；pointerdown 落到 body 的整卡拖拽（glass.js:555-562）→ **拖角=拖整张卡**。
- 建议：在 glass.js:636 再补三个 `corner` 手柄（tl/tr/bl），或至少把角热区补成 corner 模式；角部缩放按锚点对角固定（tl 拖时同时补偿 x/y）。

### C2 角部缩放只认水平位移
- windows.js:590：`let nz = (st.w + dx) / st.w;` —— 只用 dx。竖直往下拉 dy 再大也没反应；斜着拉等于只看横向 → 手感"歪"。
- 建议取 `dx` 与 `dy`（按窗口宽高比折算）里绝对值更大的那个，或按对角线投影；并对 `setSize` 后用对角锚点补偿左上角坐标（现在 setSize 以左上为锚，拖右下角没问题，做 tl/tr 手柄时必须补）。

### C3 拉伸（拉边）不吸附屏幕边
- `snapStretchW/H`（676-708）→ `stretchTargets()`（632-652）只遍历 `BrowserWindow.getAllWindows()`，**没有任何屏幕/工作区候选** → 想把卡边拉到屏幕边对齐，永远差一点。
- 拖动吸附有屏幕容器候选（771），拉伸没有 → 两套吸附不一致。

### C4 拖动吸附的屏幕容器写死主屏
- windows.js:770-771：`const wa = screen.getPrimaryDisplay().workArea;`。单屏（你现在 2560×1600 一块屏）没问题；接副屏后副屏上的卡不吸副屏边。建议 `screen.getDisplayMatching({x,y,width,height}).workArea`（和 clampToWork 一致）。

### C5 小问题
- 拉伸上限写死 1600×1400 逻辑像素（601/609/615/619），2560/4K 屏上大卡拉不宽。
- `.lg-edge-t` 顶部 22px 会盖到标题栏上方约 10px（`.lg` 从 12px 开始），在标题文字最上沿按下去会变成"拉高"而不是拖卡；可接受但属边角细节。
- 启动时 11 条 `[sizeguard] 未授权尺寸变化 …+2px 已压回`（日志实测）：每次开机每张卡都被系统先撑 2px 再压回，多一轮 setBounds，属可优化项。

---

## D. 吸附性能 / 整体性能

### D1（实测）空闲就吃 0.24 个核，内存 660MB+
- 15 个进程（1 主 + 1 GPU + 12 渲染 + 1 工具）；你没开独显，透明窗口靠 CPU 合成，代价更明显。
- 空闲 12s：gpu-process 18.2%、renderer×12 5.6%、main 0.7%；工作集 1421MB / 私有 662MB。
- 原因：每张卡一个渲染进程常驻（reap 只在"气泡收回"才 5 分钟后回收，windows.js:1001-1018），10 张 open=true 就一直活着；透明+置顶窗口叠加。
- 建议（等你决定要不要我动手）：
  1. 空闲超过 N 分钟/窗口隐藏超 30s 就回收渲染进程（把 REAP_MS 从 5 分钟降到 30-60s）；
  2. 保留的卡用 `webPreferences.backgroundThrottling` 默认开（当前没显式关，OK）但别让隐藏卡继续跑 `armPulse/warnRing` 等无限动画；
  3. 开工时跑 `--disable-gpu` 对比测试是否 GPU 进程占高。

### D2 拖动/缩放主循环 8ms 一帧（125Hz）
- `dragTimer`（870）：每帧 `screen.getCursorScreenPoint()` → `applySnap`（遍历全部可见窗口，每个 `getBounds`+`insetOf`）→ 对组内**每个**成员 `deckSetBounds`（889）→ `findFuseTarget`（892，又一轮遍历）。即使光标没动（在吸附区里），dx=dy=0 也照样 setBounds。
- `gripTimer`（571）：每帧 setSize/setBounds + setZoomFactor + send('zoom-var')。
- 建议：节流到 16ms（60Hz）；dx/dy 与上一帧相同直接 return；applySnap 只在移动>0.5px 时算。

### D3 拖动吸附无粘滞（会抖）
- `applySnap`（757-788）每次从原始光标坐标重算，取最近候选（784-785）；当两个候选距离接近（比如和 A 卡右贴、又和 B 卡左对齐同时命中），跨过中点会在两条线之间来回跳 1px。
- 拉伸那边已经有 `stickySnap`+`STRETCH_ESCAPE` 滞回（630-675），拖动这边没有 → 建议复用同款滞回（吸上后要移动超过 6px 才松口）。

### D4 其它性能点
- `applySnap`/`stretchTargets` 遍历 `BrowserWindow.getAllWindows()` 时没排除全屏飞行代理窗 `makeFlyOverlay()`（1558-1569 没设 `_isViewer`），释放动画那 320ms 里拖卡理论上会吸到全屏透明层。
- 置顶看门狗 1s×全窗口 `isAlwaysOnTop` + `win32IsTopmost` koffi（1215-1234），fgwatch 100ms tick（428）在 PS 在时每拍 `cardsMisplaced` 枚举最多 600 个顶层窗 + `cardHandles` 遍历全卡——单次很轻，但加上上面 8ms 循环在弱 CPU 上会叠加成可感的卡顿。
- `fgwatch` 在 PS 没开时 `ownTick` 每 1s 才扫一次主窗（339），OK。

---

## E. 顺手发现的小问题（不影响主流程，可一起修）

1. `drag-end`（933-935）对 hide 着的堆成员也写 `open:true`：堆里藏着的卡会被标记成打开，重启时它可能脱离堆序先被单独开出来。建议只对可见成员写 open。
2. `releaseAll` 用 `it.x/it.y` 快照能飞回原位——这条是对的，所以 A1 只在"没收纳就退出"时发作（收纳中退出必中）。
3. `ballFollowTick` 的 `config.ballPos` 是 96 口径兼容老配置，记忆本身是可靠的（实测 `ballPos=330,83` 正常）。
4. 内存/日志对你好：`orange-glass.log` 里的 `[sizeguard]`/`[snap]`/`[fg]` 都有指纹，修完可以直接看日志验证。

---

## 建议修复顺序

1. **A1** 收纳动画期间禁止 moved 写盘（最痛，1 行 flag 或隐藏后回写快照）
2. **B3** 球/控制台单击不触发全体置顶覆盖；**B1** show-card 尊重 cardClosedByUser
3. **C1 + C2** 补齐三角手柄 + 角部缩放支持 dy/对角锚点
4. **D2 + D3** 拖动节流到 16ms + 相同坐标跳过 + 添加粘滞吸附
5. **A2 + A3 + C3 + C4** 统一重开位置规则、收紧夹取、拉伸也吸屏幕边、吸附容器改用当前屏
6. **B4/B2/D1** 提示音开关、伴生开关、reap 时间缩短

> 需要动手的话直接说编号（比如"改 A1、B1、C1、D2、D3"），我改完会跑一轮实机验证再告诉你效果。
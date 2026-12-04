# Fish Audio TTS 酒馆插件

让 SillyTavern（酒馆）里的角色回复自动读出来：角色发出新回复后，插件会调用 Fish Audio 把文字合成为语音并自动播放。

默认使用免费模型 `s3-pro-free`，不需要 API 额度；也可以切换到付费模型 `s3-pro`。

## 功能

- 角色回复自动合成并播放，支持停止和重播上一段
- 设置里可填 API Key、选模型、填音色、选格式和语速
- 合成前自动清理文本：去掉 Markdown、代码块、无情绪词的 `*动作*`、括号动作和 HTML 标签
- 保留 Fish Audio 情感标签，例如 `[excited]`、`[laughing]`、`[whispering]`、`[sighing]`、`[break]`
- 正文里独立的 `user` 自动换成当前人设名再读（见下面「user 换人设名」）
- 自动识别情绪：动作和关键词转成 Fish 情绪标签（见下面「情绪怎么识别」），设置里可关
- 文本太长时按句子分段，依次合成和播放
- 可设置只读角色消息，不读用户消息

## user 换人设名

显示上正文里写的是 `user`，但直接读出来会读成英文 user。插件在合成前会自动替换，只改送去合成的文本，不改聊天里显示的原文：

- 用 SillyTavern 的 `getContext()` 拿到 `name1`（你当前的人设名）
- 把正文中独立的 `user`（不区分大小写，正则 `\buser\b`）换成人设名，所以 `username` 这类词里的一部分不会被动
- 行首的说话人标签 `user:` / `user：` 换成「人设名：」

例：人设名是「小明」时，正文 `user: 你好` 合成时会读成「小明：你好」，正文里的 `I miss user` 会读成 `I miss 小明`。

## 情绪怎么识别

先说清楚：**Fish 本身没有单独的情绪识别接口。** Fish 的情绪是靠方括号标签（例如 `[excited]`、`[laughing]`、`[whispering]`）和文本语义来推断、表达的，没有一个接口能传入一段话、返回它是什么情绪。这个插件做的，就是在合成前把动作描写和关键词转成这些方括号标签，再交给 Fish，让 Fish 按标签去演。

插件的识别分三层，设置里「自动识别情绪」默认开：

1. **原文自带的标签直接保留**：正文里已经写了 `[excited]`、`[laughing]`、`[whispering]`、`[sighing]`、`[break]` 这类标签的，原样保留送去合成，这层关掉开关也保留
2. **动作里的情绪词转标签**（开关开时）：`*动作*` 和 `（动作）` 里如果有情绪词，不再直接删掉，而是转成对应标签再合成
   - `*轻笑*`、`*哈哈*` → `[laughing]`
   - `*叹气*` → `[sighing]`
   - `*小声说*`、`*低声*` → `[whispering]`
   - `*哭*`、`*哽咽*` → `[crying]`
   - `*生气*`、`*怒*` → `[angry]`
   - `*兴奋*` → `[excited]`
   - 没有情绪词的动作（例如 `*转身离开*`）还是按原来的清理规则去掉，不会硬加标签
3. **整段没标签时兜底判断**（开关开时）：如果整段处理完没有任何情绪标签，再按正文关键词判断一个，贴在句首
   - 含哈哈 / 笑 → `[laughing]`
   - 含哭 / 哽咽 → `[crying]`
   - 含小声 / 低声 → `[whispering]`
   - 含叹气 → `[sighing]`
   - 含生气 / 怒 → `[angry]`
   - 含兴奋 / 开心 → `[excited]`
   - 都不含就不加，保持原文语气

关掉「自动识别情绪」后，第 2、3 层都不做，只保留第 1 层原文自带的标签。

## 安装步骤

### 方法一：在酒馆里安装第三方扩展（推荐）

1. 打开 SillyTavern，进入「扩展」管理页面
2. 选择「安装扩展 / Install Extension」，使用第三方扩展的安装方式，选择本插件的 ZIP 包或仓库地址进行安装
3. 安装完成后重启 SillyTavern，或刷新页面

### 方法二：手动放文件夹

把解压后的 `fish-audio-tts` 文件夹放到下面任意一个目录：

- 新版数据目录：`data/<你的用户名>/extensions/`
  - 完整路径示例：`data/default-user/extensions/fish-audio-tts/`
- 旧版目录：`public/scripts/extensions/third-party/`
  - 完整路径示例：`public/scripts/extensions/third-party/fish-audio-tts/`

放好后重启 SillyTavern，确认文件夹里直接包含 `manifest.json`、`index.js`、`settings.html`、`style.css`，不要多套一层文件夹。

## 使用方法

1. 先去 fish.audio 申请 API Key：在官网登录后打开 API Keys 页面，创建一个 Key 并复制保存，Key 只显示一次
2. 回到 SillyTavern，打开「扩展设置」，找到 **Fish Audio TTS**
3. 把 API Key 粘贴到 API Key 输入框
4. 模型选 `s3-pro-free`（免费，推荐），不要选付费的 `s3-pro`，付费模型没有额度会报 402
5. 在「音色 reference_id」里填你想用的音色 ID，留空则使用默认音色。音色 ID 可以在 fish.audio 的音色库里复制
6. 格式选 `mp3` 或 `wav`，按需要调整语速
7. 打开「自动播放」，建议同时打开「只读角色消息」
8. 「自动识别情绪」默认开着，不想要插件猜情绪就关掉，关了只保留原文自带的标签
9. 点「测试朗读」试听，正常出声后就可以开始聊天了，之后角色每次回复都会自动读出来

## 常见报错

- **401，API Key 不对**：检查 Key 是否粘贴完整、前后有没有空格，或重新创建一个 Key
- **402，付费模型没额度**：你选了 `s3-pro` 但账户没有 API 额度，改回 `s3-pro-free` 即可，不需要充值
- **429，请求太频繁**：触发限流，等一会儿再试
- **422，参数不对**：检查音色 reference_id 是否填错、格式和模型是否选对

## 关于 API Key 安全

- API Key 只保存在酒馆自己的设置里（SillyTavern 的 extensionSettings），插件代码里没有写死任何真实 Key
- 不要把填好 Key 的设置文件、截图或这个插件包公开分享给别人，别人拿到 Key 就能用你的额度
- 如果 Key 泄露了，立刻去 fish.audio 的 API Keys 页面删除旧 Key，再创建一个新的

## 文件说明

- `manifest.json`：扩展清单
- `index.js`：主逻辑，监听角色消息、清理文本、调用 Fish Audio 并播放
- `settings.html`：设置面板
- `style.css`：设置面板样式

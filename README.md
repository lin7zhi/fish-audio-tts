# Fish Audio TTS 酒馆插件

让 SillyTavern（酒馆）里的角色回复自动读出来：角色发出新回复后，插件会调用 Fish Audio 把文字合成为语音并自动播放。

默认使用免费模型 `s3-pro-free`，不需要 API 额度；也可以切换到付费模型 `s3-pro`。

## 功能

- 角色回复自动合成并播放，支持停止和重播上一段
- 设置里可填 API Key、选模型、填音色、选格式和语速
- 合成前自动清理文本：去掉 Markdown、代码块、`*动作*`、括号动作和 HTML 标签
- 保留 Fish Audio 情感标签，例如 `[excited]`、`[laughing]`、`[whispering]`、`[break]`
- 文本太长时按句子分段，依次合成和播放
- 可设置只读角色消息，不读用户消息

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
8. 点「测试朗读」试听，正常出声后就可以开始聊天了，之后角色每次回复都会自动读出来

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

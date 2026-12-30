# 发布到 GitHub（让别人直接用「安装扩展程序」安装）

这个文件夹已经是一个 `main` 分支的本地 Git 仓库，根目录的 `manifest.json` 就是 SillyTavern 安装时读取的入口。

1. 在 GitHub 新建一个**公开空仓库**，建议名 `st-illustrated-chatbook`。如想显示自己的作者名，可先改 `manifest.json` 的 `author`。
2. 在本目录执行：

   ```powershell
   git remote add origin https://github.com/<你的用户名>/st-illustrated-chatbook.git
   git push -u origin main
   ```

3. 把仓库主页地址（如 `https://github.com/<你的用户名>/st-illustrated-chatbook`）发给别人。
4. 对方在 SillyTavern 的「扩展」面板点 **Install Extension / 安装扩展程序**，粘贴 URL，确认第三方扩展警告即可。
5. 以后更新：在 `source/` 下 `npm install`、`npm run build`，把生成的 `dist/` 复制回根目录，改 `manifest.json` 的 `version`，提交并推送。对方可在扩展管理里点更新。

注意：仓库根目录必须直接有 `manifest.json`，不要把它再放进一个 `st-illustrated-chatbook/` 子文件夹。仓库必须是公开的；私有仓库需要服务器端 Git 凭据。可选依赖（酒馆助手、智绘姬）要由对方自行安装。

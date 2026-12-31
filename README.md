# 行间译 · 网页双语翻译

在 Microsoft Edge 中打开网页，点击 **翻译整页**，就能在每段原文下方阅读译文。原文、链接和文字样式得以保留。随扩展附带的英语到简体中文模型可以离线使用，无需注册或填写密钥。

[下载扩展包](https://github.com/OrangeCatzhang/edge-bilingual/releases/latest) · [隐私政策](PRIVACY.md) · [报告问题](https://github.com/OrangeCatzhang/edge-bilingual/issues)

![月球科普文章的双语阅读效果，译文在原文下方](docs/reading.png)

## 安装

1. 在 [Releases](https://github.com/OrangeCatzhang/edge-bilingual/releases/latest) 下载 `edge-bilingual-1.0.1.zip`，解压到一个固定文件夹。
2. 在 Edge 地址栏输入 `edge://extensions/`，开启开发人员模式，点击“加载解压缩的扩展”。
3. 选中直接包含 `manifest.json` 的文件夹。用源码安装时，选择仓库中的 `extension` 目录，无需编译。
4. 打开一个普通网页，从工具栏打开“行间译”，检查语言并点击“翻译整页”。关闭面板后，翻译仍会继续。

<img src="docs/popup.png" width="340" alt="行间译翻译面板">

点击“恢复原文”可移除译文并停止观察页面变化。默认会继续翻译当前页面新增或改写的文字，右上角设置可以关闭这项功能。

## 选择引擎

| 选项 | 翻译方式 |
| --- | --- |
| 本机自动选择（默认） | 优先使用浏览器已有的翻译模型。英语译成简体中文时，如果本机语言包不可用，会改用随包附带的离线模型。其他语言可能需要浏览器下载语言包。 |
| Microsoft Edge 本机翻译 | 使用 [Edge Translator API](https://learn.microsoft.com/microsoft-edge/web-platform/translator-api)，首次下载对应语言包时请保持扩展面板打开。可用语言组合取决于设备与浏览器。 |
| 离线英译中 | 使用 Mozilla 英译简体中文模型和 Bergamot 运行库，不需要联网或密钥。 |
| Microsoft Azure Translator | 自选的云端服务，使用个人提供的国际版 Azure Translator 资源。翻译文字会发给微软，费用按资源定价层计算。 |

若要使用云端翻译，请先[核实资源定价](https://azure.microsoft.com/zh-cn/pricing/details/translator/)。在设置里选择 Azure，填入自己的资源密钥与区域代码。全局资源的区域可以留空。阅读数据发送说明后勾选同意，并授权访问翻译接口。密钥仅在当前浏览器会话中保存。请勿在问题报告或截图中包含密钥和私人网页内容。

## 功能边界

- 处理主文档中可读取的网页文字，包括标题、段落、列表项、表格单元格及部分开放的 Shadow DOM。换行按原文结构划分，文字会随页面宽度自动折行。
- 跳过输入框、可编辑区域、代码块和标记为不翻译的区域。图片、画布、内嵌框架、浏览器内部页面、扩展商店和内置 PDF 阅读器不在翻译范围内。
- 网页声明的语言可能有误，可手动改选。机器翻译可能误译专业术语，固定高度的网页组件可能截断译文。

## 代码与第三方组件

`popup.js` 管理面板与设置，`content.js` 读取页面和插入译文，`background.js` 协调请求。`offline.js` 在本机加载模型，`azure.js` 仅在选择 Azure 时调用微软接口。

[Mozilla 模型](extension/models/SOURCE.txt)与 [Bergamot 运行库](extension/bergamot/SOURCE.txt)附带各自的来源、校验值及 MPL 2.0 许可全文。扩展由独立开发者发布，与微软和 Mozilla 没有隶属关系。

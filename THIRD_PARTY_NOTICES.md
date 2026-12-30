# 第三方组件说明

发布包里的 `dist/index.js` 是一个打包后的浏览器模块，包含下列开源组件。各组件的版权归其作者所有，按各自的许可证使用。完整许可证文本见 `licenses/` 目录。

| 组件 | 版本 | 许可证 | 用途 |
|---|---|---|---|
| [pdf-lib](https://github.com/Hopding/pdf-lib) | 1.17.1 | MIT | 生成带目录链接、书签和可选文本的 PDF |
| [@pdf-lib/fontkit](https://github.com/Hopding/fontkit) | 1.1.1 | MIT | 在浏览器中解析和嵌入 OpenType/TrueType 字体 |
| [fflate](https://github.com/101arrowz/fflate) | 0.8.4 | MIT | 在浏览器中生成 EPUB（ZIP） |
| [pako](https://github.com/nodeca/pako) | 1.0.11 | MIT AND Zlib | fontkit 的字体压缩支持 |
| [@pdf-lib/standard-fonts](https://github.com/Hopding/standard-fonts) | 1.0.0 | MIT | pdf-lib 依赖 |
| [@pdf-lib/upng](https://github.com/Hopding/UPNG.js) | 1.0.1 | MIT | pdf-lib 的 PNG 支持 |
| [tslib](https://github.com/Microsoft/tslib) | 1.14.1 | 0BSD | pdf-lib 依赖的 TypeScript 运行时辅助代码 |

仅用于开发和测试、不包含在扩展运行路径里的工具：

| 组件 | 许可证 | 用途 |
|---|---|---|
| [esbuild-wasm](https://github.com/evanw/esbuild) | MIT | 将 `src/` 打包为 `dist/index.js` |
| [playwright-core](https://github.com/microsoft/playwright) | Apache-2.0 | 在隔离测试实例里自动操作 Edge 进行验证 |

## 字体

PDF 使用 **Noto Serif SC Regular**（由 Noto Serif SC 可变字体生成 wght=400 的静态实例）。字体版权与许可：

> Copyright (c) 2017-2023 Adobe (http://www.adobe.com/).
>
> This Font Software is licensed under the SIL Open Font License, Version 1.1.

完整许可见 `OFL-NotoSerifSC.txt`。该字体作为 PDF 的子集/完整字体嵌入，不单独销售。

本扩展自身的源码和构建文件采用 MIT 许可证，见 `LICENSE`。

# 用一张自己的房间照片运行 Beyond the First View

[下载独立代码包](https://github.com/Eurusnvd/cs172-3dgs-editing/releases/download/workflow-v1.0.0/Beyond-the-First-View-workflow.zip) · [完整参数和服务协议](README.md) · [观看宿舍演示](https://eurusnvd.github.io/cs172-3dgs-editing/)

把照片放在自己的电脑上运行。每次处理一个物体，生成可以在高斯编辑器中打开的 `final.ply`。网页继续用于查看录好的宿舍实验，网页不接收个人照片和密钥。

## 1. 安装

准备 Python 3.10 或 3.11、Git、Node.js 18.3 以上版本，推荐 NVIDIA 显卡。解压独立包后在含有 `run.py` 的目录打开终端。也可以克隆仓库后进入 `workflow`。

以下用 Windows PowerShell 7 和 CUDA 13.0 举例。根据自己驱动在 [PyTorch 官网](https://pytorch.org/get-started/locally/)选择对应的安装命令。Linux 和 macOS 使用 `source .venv/bin/activate` 激活环境。没有 CUDA 时，在运行命令末尾加 `--device cpu`，速度会慢很多。

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cu130
python -m pip install -r requirements.txt
node --version
python -m unittest -v test_workflow
```

测试不消耗 Tripo 额度。第一次执行真实推理会联网下载模型，请预留几 GB 硬盘空间。已有权重可以通过环境变量 `SHARP_CHECKPOINT` 指向权重文件，通过 `DINO_MODEL` 和 `SAM_MODEL` 指向两个 Hugging Face 模型目录。

## 2. 先看本地选区

将 `room.jpg` 换成自己的照片路径，路径有空格时用引号括起来。

```powershell
python run.py room.jpg --out runs/my-room --prepare-only
```

SHARP 从照片生成三维场景。规则型 Agent 用 Grounding DINO 在预设物体类别中自动检测并排序，再让 SlimSAM 勾出轮廓。Smart Segment 把二维轮廓投到高斯点上做图割，再根据深度过滤背景。无需大语言模型密钥。

在 `runs/my-room` 里依次检查 `detections.jpg`、`support.png` 和 `cutout.png`。最后一张透明图是将交给 Tripo 的内容。请确认选对物体，裁图里没有敏感信息。想指定类别时可以改用 `--objects "chair,stool" --target 0`，编号从 0 开始。更换照片、类别或编号时使用新的输出目录。

## 3. 生成并融合

在 [Tripo](https://github.com/Tripo-Developer/tripo-python-sdk) 配置自己的 API 账号。下面的第一行会在当前终端隐藏输入密钥。使用中国区账号时，先执行 `$env:TRIPO_REGION = "cn"`。使用 Bash 时通过环境变量 `TRIPO_API_KEY` 配置。

```powershell
$env:TRIPO_API_KEY = Read-Host 'Tripo API key' -MaskInput
python run.py room.jpg --out runs/my-room --tripo api
```

**这一步可能扣除 Tripo 额度。** 也可以直接用第二条命令从新照片一次跑完，程序会自动上传裁图。默认保留原物体，在其可见表面后方补上对齐通过的候选几何。每次运行会从左右两侧观察场景，补颜色和深度，再把缺失区域转换成新的高斯点。程序会记录任务 ID，正常中断时用相同参数继续。若 `task.json` 里的 ID 为空，请先到服务端检查是否已经扣费或建立任务，详见[恢复说明](README.md#controls-and-recovery)。

- 查看 `final.ply` 和 `report.json`。可以用 [SuperSplat](https://github.com/playcanvas/supersplat) 等高斯编辑器打开 PLY。
- 对比 `restore/local/left` 和 `restore/local/right` 中的 `before.png`、`holes.png`、`after.png`。检查旋转后有没有涂抹、悬浮或遮挡错误。
- 查看 `fit.png` 与 `fit.json`。如果出现 `rejected`，程序会保留原物体，独立执行背景补全，不会强行替换。

## 4. 替换或复用已有物体

```powershell
python run.py room.jpg --out runs/my-room --tripo api --mode replace
python run.py room.jpg --out runs/my-room --tripo api --rgbd sharp
python run.py room.jpg --out runs/local --objects chair --asset chair.glb
```

第一条复用同一个候选，只有对齐检查通过才移除原选区。第二条用修复后的深度再次引导 SHARP 生成补丁。第三条直接读取已有 GLB 或高斯 PLY，可跳过 Tripo。切换模式前请另存需要保留的 `final.ply` 和报告，同一目录的顶层结果会更新。

## 复现范围

公开版 Tripo 接口返回带纹理的 GLB，程序采样为高斯点。本地 RGB-D 采用颜色与逆深度修补，可选深度引导 SHARP。宿舍演示用的是直接输出高斯 PLY 的内部服务和专用 FLUX、LDCM 权重。有相应权限时可以使用[原服务适配器](README.md#research-services)。外部 RGB-D 程序可能向服务端发送整张房间视图，默认本地模式不会。

已用另一张房间照片、原 Tripo 服务和本地补全跑通，验证了保留原貌和原位替换两种模式。公开 Tripo API 已用真实 SDK 和模拟网络响应测试，尚未执行付费调用。单张照片只能估计不可见区域。当前版本每次操作一个物体，宿舍演示里多件装饰物的自动摆放尚未通用化。

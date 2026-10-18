# AI 接入说明

ClothTwin 的所有「智能」能力都收敛在一个接口后面：`src/services/ai/types.ts` 里的 `AiProvider`。
页面只依赖这个接口，不关心背后是本地规则还是远端大模型。

```
页面 ──► services/ai/index.ts (gatewayProvider) ──► AiProvider 实现
                    │
                    └─ 未配置网关时自动退回 localProvider
```

## 1. 契约

```ts
export interface AiProvider {
  readonly id: string
  readonly label: string
  detectMaterial(input: MaterialInput): Promise<MaterialReading>
  quoteCare(input: CareInput): Promise<CareQuote>
  quoteResale(garment: Garment): Promise<ResaleQuote>
  suggestOutfits(input: OutfitInput): Promise<OutfitSuggestion[]>
}
```

四个方法的入参与出参定义在 `src/types.ts`。要点：

| 方法 | 输入 | 输出要点 |
| --- | --- | --- |
| `detectMaterial` | 品类、主色、图案、用户声明面料 | `material` / `confidence`(0–1) / `careLabels` / `notes` |
| `quoteCare` | 衣物品类、版型参数、瑕疵列表、时效档 | `total` 与 `breakdown[]`（每项要有 label 与金额） |
| `quoteResale` | 整件衣物（含成色、洗护次数、原价） | `value` / `depreciation` / `reasons[]` |
| `suggestOutfits` | 全部衣物、返回条数上限 | 每条要有 `garmentIds` / `score` / `reasons[]` |

**可解释性是硬要求。** 四个方法都必须返回人能读的理由数组，因为界面会把这些理由原样展示给用户，
而不是只给一个分数。

## 2. 配置远端网关

在项目根目录建 `.env.local`：

```bash
VITE_AI_GATEWAY=https://your-gateway.example.com/clothtwin
VITE_AI_TOKEN=your-token
```

`gatewayProvider` 会向 `VITE_AI_GATEWAY` 依次 POST 四个路径：

```
POST {gateway}/material     ← detectMaterial
POST {gateway}/care-quote   ← quoteCare
POST {gateway}/resale-quote ← quoteResale
POST {gateway}/outfits      ← suggestOutfits
```

请求体为对应入参的 JSON，`Authorization: Bearer ${VITE_AI_TOKEN}`。
响应体必须直接是上面表格里的输出对象。

**任何异常都会静默退回本地实现**（网络错误、非 2xx、JSON 解析失败、超时）。
这条兜底是刻意的：比赛现场断网也要能完整演示。

## 3. 换成讯飞星火

`localProvider` 里四个方法各自是一个纯函数，替换成远端调用时不需要动任何页面。
若要接星火，推荐在网关侧做，而不是把 AppSecret 打进前端包：

1. 网关接收上面的四个请求；
2. 网关用星火 HTTP/WebSocket 接口完成推理；
3. 把结果整理成 `MaterialReading` / `CareQuote` / `ResaleQuote` / `OutfitSuggestion` 的形状返回。

结构化输出建议用 JSON Schema 约束，避免大模型返回自由文本后再用正则去抠字段。

## 4. 本地实现的边界

`src/services/ai/local.ts` 是**可解释的规则引擎**，不是模型：

- `detectMaterial`：品类 + 图案 + 用户声明的先验表，置信度由命中强度给出；
- `quoteCare`：`品类基价 × 面料系数 × 污损系数 × 时效系数`，每一项都进 breakdown；
- `quoteResale`：按穿着次数、洗护次数、瑕疵等级做折旧，折旧项逐条列出；
- `suggestOutfits`：色相距离 0.42 + 图案密度 0.26 + 成色 0.16 + 场景 0.16 加权。

它的作用是**保证离线可演示**，并在接上真模型后作为降级路径与对照基线。
不要为了「看起来更 AI」而在这里加随机数——分数必须能被解释。

# V1.0 真实数据接口验收记录（2026-12-08）

## 1. 实际公网接口检查

测试坐标：22.2°N、113.7°E。测试目的是核验接口可用性、数据结构、单位、时间轴和空间网格，不代表该坐标已有现场腐蚀实测。

| 接口/产品 | 实际结果 | 当前判定 |
|---|---|---|
| CAMS EAC4 SO2 | 2025年12个原始月样本，ML60，kg/kg，0.75°月平均，返回最近网格22.5°N、114.0°E | 已验证 |
| CAMS Forecast SO2 | 41个3小时样本，0–120 h，ML137，kg/kg，循环2026-12-07 12 UTC，网格22.0°N、113.6°E | 已验证 |
| Open-Meteo ERA5 Archive | 2025-01-01返回24小时，温度/露点/RH/降水/气压/云量/10m及100m风/短波/BLH字段和单位完整 | 已验证为Fallback |
| Open-Meteo Marine | 2025-01-01返回24小时波高/波周期/波向 | 已验证为Fallback |
| Direct Gateway /api/direct | HTTP 200，gatewayHealthy=true，但dataAvailable=false；ERA5/CAMS/CMEMS Direct未配置 | 未通过Direct数据验收 |
| CMEMS盐度/SST | 当前Marine fallback响应未包含盐度/SST | 未验收 |

CAMS EAC4实际返回的时间戳按月标记，平台适配器按UTC年月扩展至对应小时；这只是月平均值对齐，不是小时实测数据。

## 2. V1.0代码整改

- 将V1.0分支Direct URL从旧v322地址切换到当前v332稳定健康端点，避免继续请求已失效的旧域名。
- 后端ADS请求由SO2单变量扩展为SO2 + SS1 + SS2 + SS3四变量。
- SS1/SS2/SS3字段按CAMS官方变量名请求，分别对应0.03–0.5、0.5–5、5–20 μm。
- 后端严格检查四变量的NetCDF映射、时间长度、时间轴唯一递增及kg/kg质量混合比单位。
- 前端按字段分别记录月覆盖率/预报覆盖率、缺失月份、RH80质量基准、干质量4.3及粒径1.99元数据。
- 三档海盐字段缺失时保持MISSING；可保留已有Direct值，不以0替代。
- 多年度统计对SO2和SS1/SS2/SS3分别汇总，避免只统计SO2覆盖率。

## 3. 尚未完成的真实验收

V1.0后端四变量扩展尚未部署到Vercel Preview；当前公网生产端点仍是旧版SO2-only接口。因此不能把当前已验证的SO2结果写成“三档CAMS海盐已实测通过”。

仓库当前没有关联Vercel项目的Preview部署。已准备手动Preview部署工作流，需使用GitHub Secret VERCEL_TOKEN、CAMS_ADS_API_KEY执行；该流程不应使用生产部署模式，也不修改生产别名。

## 4. 验收结论

- CAMS SO2历史/月平均与当前预报接口：通过首轮公网数据结构验收。
- ERA5与Marine fallback：通过单日接口与字段单位验收；不等于完整年度覆盖验收。
- Direct ERA5/CAMS/CMEMS：未通过，服务未配置。
- CAMS海盐三粒径：数据产品已由官方文档确认存在，代码已扩展，真实ADS端到端验收待Preview部署。
- CMEMS盐度/SST：未通过。
- 独立腐蚀实测验证：等待合格ISO 9226数据与26点Benchmark原始表。

**本记录不构成模型精度合格、ISO符合性或现场腐蚀预测准确性声明。**

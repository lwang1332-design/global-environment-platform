import json
import math
import os
import tempfile
from datetime import datetime, timezone, timedelta
from http.server import BaseHTTPRequestHandler
from pathlib import Path

ALLOWED_ORIGINS = {"https://lwang1332-design.github.io"}
USERNAME = os.environ.get("COPERNICUSMARINE_SERVICE_USERNAME")
PASSWORD = os.environ.get("COPERNICUSMARINE_SERVICE_PASSWORD")
HISTORICAL_DATASET = "cmems_mod_glo_phy_my_0.083deg_P1D-m"
CURRENT_DATASET = "cmems_mod_glo_phy_anfc_0.083deg_P1D-m"


def _number(value):
    try:
        number = float(value)
        return number if math.isfinite(number) else None
    except (TypeError, ValueError):
        return None


def _json(handler, status, body):
    raw = json.dumps(body, ensure_ascii=False, allow_nan=False).encode("utf-8")
    handler.send_response(status)
    handler._cors()
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Cache-Control", "no-store")
    handler.send_header("Content-Length", str(len(raw)))
    handler.end_headers()
    handler.wfile.write(raw)


def _find_coord(ds, names):
    return next((name for name in names if name in ds.coords), None)


def _time_strings(values):
    import pandas as pd
    result = []
    for value in values:
        stamp = pd.Timestamp(value)
        if stamp.tzinfo is None:
            stamp = stamp.tz_localize("UTC")
        else:
            stamp = stamp.tz_convert("UTC")
        result.append(stamp.isoformat().replace("+00:00", "Z"))
    return result


def _extract(path, lat, lon):
    import numpy as np
    import xarray as xr

    with xr.open_dataset(path) as ds:
        lat_name = _find_coord(ds, ("latitude", "lat"))
        lon_name = _find_coord(ds, ("longitude", "lon"))
        time_name = _find_coord(ds, ("time", "valid_time"))
        if not lat_name or not lon_name or not time_name:
            raise RuntimeError("CMEMS NetCDF缺少经纬度或时间坐标")

        lon_values = np.asarray(ds[lon_name].values)
        lon_min = float(np.nanmin(lon_values))
        lon_max = float(np.nanmax(lon_values))
        query_lon = lon % 360 if lon_min >= 0 and lon_max > 180 else lon
        point = ds.sel({lat_name: lat, lon_name: query_lon}, method="nearest")

        depth_name = _find_coord(point, ("depth", "deptht", "z"))
        depth_value = None
        if depth_name:
            depth_values = np.asarray(point[depth_name].values).reshape(-1)
            if len(depth_values):
                depth_value = float(depth_values[0])
                point = point.isel({depth_name: 0})

        output, units = {}, {}
        for field, candidates in {
            "salinity": ("so", "sea_water_salinity"),
            "sst": ("thetao", "sea_water_potential_temperature"),
        }.items():
            key = next((candidate for candidate in candidates if candidate in point.data_vars), None)
            if key is None:
                raise RuntimeError(f"CMEMS数据缺少必需变量：{field}")
            variable = point[key].squeeze(drop=True)
            values = np.asarray(variable.values, dtype=float).reshape(-1)
            clean = [float(value) if np.isfinite(value) else None for value in values]
            unit = str(variable.attrs.get("units", ""))
            if field == "sst" and unit.strip().lower() in {"k", "kelvin"}:
                clean = [None if value is None else value - 273.15 for value in clean]
                unit = "°C"
            output[field] = clean
            units[field] = unit or ("PSU" if field == "salinity" else "°C")

        times = _time_strings(np.asarray(point[time_name].values).reshape(-1))
        if len(times) != len(output["salinity"]) or len(times) != len(output["sst"]):
            raise RuntimeError("CMEMS时间轴与变量数组长度不一致")
        grid = {
            "latitude": float(point[lat_name].values),
            "longitude": float(point[lon_name].values),
            "depthM": depth_value,
        }
        return times, output, units, grid


def _run_request(payload):
    if not USERNAME or not PASSWORD:
        raise RuntimeError("NOT_CONFIGURED: COPERNICUSMARINE_SERVICE_USERNAME/PASSWORD未配置")

    lat, lon = _number(payload.get("lat")), _number(payload.get("lon"))
    mode = str(payload.get("mode", "")).lower()
    if lat is None or lon is None or abs(lat) > 90 or abs(lon) > 180:
        raise ValueError("经纬度无效")
    if mode not in {"historical", "current"}:
        raise ValueError("mode仅支持historical/current")

    now = datetime.now(timezone.utc)
    if mode == "historical":
        year = int(payload.get("year"))
        if year < 1993 or year >= now.year:
            raise ValueError("CMEMS历史年份必须在1993年至上一完整年份之间")
        start = datetime(year, 1, 1, tzinfo=timezone.utc)
        end = datetime(year, 12, 31, 23, 59, tzinfo=timezone.utc)
        dataset = HISTORICAL_DATASET
        product = "GLOBAL_MULTIYEAR_PHY_001_030"
        source = "Copernicus Marine Global Ocean Physics Reanalysis"
    else:
        start = (now - timedelta(days=2)).replace(hour=0, minute=0, second=0, microsecond=0)
        end = (now + timedelta(days=7)).replace(hour=0, minute=0, second=0, microsecond=0)
        dataset = CURRENT_DATASET
        product = "GLOBAL_ANALYSISFORECAST_PHY_001_024"
        source = "Copernicus Marine Global Ocean Physics Analysis and Forecast"

    import copernicusmarine
    with tempfile.TemporaryDirectory(prefix="cmems-p0-") as temp_dir:
        filename = "cmems_surface_daily.nc"
        output_path = Path(temp_dir) / filename
        copernicusmarine.subset(
            dataset_id=dataset,
            username=USERNAME,
            password=PASSWORD,
            variables=["so", "thetao"],
            minimum_longitude=lon,
            maximum_longitude=lon,
            minimum_latitude=lat,
            maximum_latitude=lat,
            minimum_depth=0,
            maximum_depth=1,
            start_datetime=start.isoformat(),
            end_datetime=end.isoformat(),
            coordinates_selection_method="nearest",
            output_directory=temp_dir,
            output_filename=filename,
            file_format="netcdf",
            netcdf3_compatible=True,
            disable_progress_bar=True,
            overwrite=True,
        )
        if not output_path.exists():
            candidates = list(Path(temp_dir).glob("*.nc"))
            if not candidates:
                raise RuntimeError("Copernicus Marine未生成NetCDF结果")
            output_path = candidates[0]
        times, values, units, grid = _extract(str(output_path), lat, lon)

    coverage = {
        key: sum(value is not None for value in values[key]) / max(1, len(times))
        for key in ("salinity", "sst")
    }
    return {
        "version": "3.3.3",
        "configured": True,
        "source": source,
        "product": product,
        "dataset": dataset,
        "mode": mode,
        "temporalResolution": "daily",
        "surfaceTemperatureBasis": "thetao：最上层海水位势温度；作为近表层温度使用，不等同于卫星L4皮肤温度",
        "time": times,
        **values,
        "units": units,
        "grid": grid,
        "fieldCoverage": coverage,
        "coverage": min(coverage.values()),
        "retrievedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    }


class handler(BaseHTTPRequestHandler):
    def _cors(self):
        origin = self.headers.get("Origin")
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
        self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        origin = self.headers.get("Origin")
        if origin and origin not in ALLOWED_ORIGINS:
            return _json(self, 403, {"error": {"code": "ORIGIN", "message": "Origin not allowed"}})
        configured = bool(USERNAME and PASSWORD)
        return _json(self, 200, {
            "version": "3.3.3",
            "gatewayHealthy": True,
            "configured": configured,
            "dataAvailable": False,
            "service": "CMEMS",
            "message": "凭据已配置；仍需通过本次数据请求验证变量与覆盖率" if configured else "Copernicus Marine账号凭据未配置",
        })

    def do_POST(self):
        origin = self.headers.get("Origin")
        if origin and origin not in ALLOWED_ORIGINS:
            return _json(self, 403, {"error": {"code": "ORIGIN", "message": "Origin not allowed"}})
        try:
            length = int(self.headers.get("Content-Length", "0") or "0")
            payload = json.loads(self.rfile.read(length) or b"{}")
            result = _run_request(payload)
            return _json(self, 200, result)
        except ValueError as exc:
            return _json(self, 400, {"error": {"code": "INPUT", "message": str(exc)}})
        except Exception as exc:
            message = str(exc)
            code = "NOT_CONFIGURED" if message.startswith("NOT_CONFIGURED:") else "CMEMS_UPSTREAM"
            return _json(self, 503 if code == "NOT_CONFIGURED" else 502, {
                "version": "3.3.3",
                "configured": code != "NOT_CONFIGURED",
                "dataAvailable": False,
                "error": {"code": code, "message": message[:500]},
            })

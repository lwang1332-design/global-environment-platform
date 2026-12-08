import importlib.util
import pathlib
import tempfile
import unittest
import zipfile
from datetime import datetime, timezone

MODULE=pathlib.Path(__file__).parents[1]/'direct-backend'/'api'/'so2.py'
spec=importlib.util.spec_from_file_location('marine_so2',MODULE)
so2=importlib.util.module_from_spec(spec)
spec.loader.exec_module(so2)

class TestCamsSo2Requests(unittest.TestCase):
    def test_eac4_request_contract(self):
        x=so2.build_eac4_request(2025,10.9,106.6)
        self.assertEqual(x['dataset'],'cams-global-reanalysis-eac4-monthly')
        r=x['request']
        self.assertEqual(r['variable'],list(so2.CAMS_ADS_VARIABLES.values()))
        self.assertEqual(r['model_level'],['60'])
        self.assertEqual(r['variable'][1:],[
            'sea_salt_aerosol_0.03-0.5um_mixing_ratio',
            'sea_salt_aerosol_0.5-5um_mixing_ratio',
            'sea_salt_aerosol_5-20um_mixing_ratio',
        ])
        self.assertEqual(r['year'],['2025'])
        self.assertEqual(len(r['month']),12)
        self.assertEqual(r['product_type'],['monthly_mean'])
        self.assertEqual(r['data_format'],'netcdf')
        self.assertEqual(r['download_format'],'unarchived')
        self.assertEqual(len(r['area']),4)

    def test_forecast_request_contract(self):
        cycle=datetime(2026,9,13,0,tzinfo=timezone.utc)
        x=so2.build_forecast_request(10.9,106.6,cycle)
        self.assertEqual(x['dataset'],'cams-global-atmospheric-composition-forecasts')
        r=x['request']
        self.assertEqual(r['variable'],list(so2.CAMS_ADS_VARIABLES.values()))
        self.assertEqual(r['model_level'],['137'])
        self.assertEqual(r['variable'],list(so2.CAMS_ADS_VARIABLES.values()))
        self.assertEqual(r['date'],['2026-09-13'])
        self.assertEqual(r['time'],['00:00'])
        self.assertEqual(r['type'],['forecast'])
        self.assertEqual(r['leadtime_hour'][0],'0')
        self.assertEqual(r['leadtime_hour'][-1],'120')
        self.assertTrue(all(int(b)-int(a)==3 for a,b in zip(r['leadtime_hour'],r['leadtime_hour'][1:])))
        self.assertEqual(r['data_format'],'netcdf_zip')

    def test_cams_field_aliases_and_rh80_basis_are_explicit(self):
        self.assertEqual(so2.CAMS_ADS_VARIABLES['ss1'],'sea_salt_aerosol_0.03-0.5um_mixing_ratio')
        self.assertEqual(so2.CAMS_ADS_VARIABLES['ss2'],'sea_salt_aerosol_0.5-5um_mixing_ratio')
        self.assertEqual(so2.CAMS_ADS_VARIABLES['ss3'],'sea_salt_aerosol_5-20um_mixing_ratio')
        self.assertEqual(so2._canonical_mixing_ratio_unit('kg kg**-1'),'kg kg**-1')
        self.assertEqual(so2._canonical_mixing_ratio_unit('kg/kg'),'kg/kg')
        with self.assertRaises(RuntimeError): so2._canonical_mixing_ratio_unit('g/kg')

    def test_netcdf_variable_mapping_rejects_missing_or_ambiguous_fields(self):
        class Var:
            def __init__(self,attrs): self.attrs=attrs
        class Dataset:
            def __init__(self,items): self.data_vars=items
            def __getitem__(self,key): return self.data_vars[key]
        ds=Dataset({
            'sulphur_dioxide':Var({'units':'kg kg**-1'}),
            'aermr01':Var({'units':'kg kg**-1'}),
            'aermr02':Var({'units':'kg kg**-1'}),
            'aermr03':Var({'units':'kg kg**-1'}),
        })
        self.assertEqual(so2._find_cams_vars(ds),{'so2':'sulphur_dioxide','ss1':'aermr01','ss2':'aermr02','ss3':'aermr03'})
        with self.assertRaises(RuntimeError): so2._find_cams_vars(Dataset({'sulphur_dioxide':Var({})}))

    def test_open_dataset_merges_all_netcdf_files_in_forecast_zip(self):
        import numpy as np
        import xarray as xr
        with tempfile.TemporaryDirectory() as td:
            one=pathlib.Path(td)/'so2.nc';two=pathlib.Path(td)/'sea_salt.nc';archive=pathlib.Path(td)/'cams.zip'
            coords={'valid_time':[np.datetime64('2025-01-15T12:00:00')],'latitude':[10.5],'longitude':[106.5]}
            xr.Dataset({'sulphur_dioxide':(('valid_time','latitude','longitude'),np.array([[[1e-9]]]),{'units':'kg kg**-1'})},coords=coords).to_netcdf(one)
            xr.Dataset({
                'aermr01':(('valid_time','latitude','longitude'),np.array([[[2e-9]]]),{'units':'kg kg**-1'}),
                'aermr02':(('valid_time','latitude','longitude'),np.array([[[3e-9]]]),{'units':'kg kg**-1'}),
                'aermr03':(('valid_time','latitude','longitude'),np.array([[[4e-9]]]),{'units':'kg kg**-1'}),
            },coords=coords).to_netcdf(two)
            with zipfile.ZipFile(archive,'w') as zf:
                zf.write(one,arcname='so2.nc');zf.write(two,arcname='sea_salt.nc')
            ds=so2._open_dataset(str(archive))
            try:
                self.assertEqual(set(so2._find_cams_vars(ds)),{'so2','ss1','ss2','ss3'})
            finally: ds.close()

    def test_latest_cycle_has_eight_hour_safety_lag(self):
        now=datetime(2026,9,13,13,30,tzinfo=timezone.utc)
        self.assertEqual(so2._latest_cycle(now),datetime(2026,9,13,0,tzinfo=timezone.utc))
        now=datetime(2026,9,13,22,30,tzinfo=timezone.utc)
        self.assertEqual(so2._latest_cycle(now),datetime(2026,9,13,12,tzinfo=timezone.utc))

    def test_resumable_job_token_round_trip(self):
        payload={
            'requestId':'7e7c72fc-2191-4cd6-86f0-18fa957435d2',
            'lat':10.9,'lon':106.6,'mode':'current','year':None,
            'dataset':'cams-global-atmospheric-composition-forecasts',
            'modelLevel':'137','resolution':'~0.4° / 3 h / 5 d','back':0,
            'cycle':'2026-09-13T00:00:00Z'
        }
        token=so2._encode_job(payload)
        self.assertRegex(token,r'^[A-Za-z0-9_-]+$')
        decoded=so2._decode_job(token)
        self.assertEqual(decoded['requestId'],payload['requestId'])
        self.assertEqual(decoded['mode'],'current')
        self.assertEqual(decoded['cycle'],payload['cycle'])

    def test_invalid_job_token_is_rejected(self):
        with self.assertRaises(ValueError):
            so2._decode_job('bad token!')

if __name__=='__main__':
    unittest.main()

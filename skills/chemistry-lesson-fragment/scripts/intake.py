import argparse,json
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument('--input',required=True);p.add_argument('--output',required=True);a=p.parse_args()
src=Path(a.input);text=src.read_text(encoding='utf-8').strip()
if not text:raise SystemExit('输入为空，停止制作')
lines=[x.strip() for x in text.splitlines() if x.strip()]
result={'source_file':src.name,'content_lines':lines,'pending':['公式、数值与图片仍需教师对照原件审核'],'status':'读取完成，未生成新专业结论'}
dest=Path(a.output);dest.parent.mkdir(parents=True,exist_ok=True);dest.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
print('Saved: '+dest.name)

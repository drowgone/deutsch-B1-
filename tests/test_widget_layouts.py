import unittest
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1] / "android/src/main"
ANDROID = "{http://schemas.android.com/apk/res/android}"
PAIRS = {
    "DailyWidget": "daily", "FlashcardsWidget": "flash", "ArticlesWidget": "article",
    "MatchWidget": "match", "SpellWidget": "spell", "QuizWidget": "quiz",
    "SrsWidget": "srs", "BuilderWidget": "builder",
}
VIEW_IDS = {
    "w_mark", "w_title", "w_badge", "w_setup", "w_prompt", "w_detail",
    "w_row", "w_one", "w_two", "w_three", "w_meta", "w_next",
}

class WidgetLayoutTests(unittest.TestCase):
    def test_every_provider_has_custom_preview_and_valid_remoteviews_layout(self):
        manifest = ET.parse(ROOT / "AndroidManifest.xml").getroot()
        for receiver in manifest.findall("application/receiver"):
            name = receiver.attrib[ANDROID+"name"].removeprefix(".")
            if name not in PAIRS:
                continue
            mode = PAIRS[name]
            meta = receiver.find("meta-data")
            self.assertEqual(meta.attrib[ANDROID+"resource"], f"@xml/widget_{mode}")
            config=ET.parse(ROOT / f"res/xml/widget_{mode}.xml").getroot()
            self.assertEqual(config.attrib[ANDROID+"previewLayout"], f"@layout/widget_{mode}")
            for attr in ("previewLayout", "initialLayout"):
                layout = config.attrib[ANDROID+attr][8:]
                root = ET.parse(ROOT / f"res/layout/{layout}.xml").getroot()
                ids={n.attrib.get(ANDROID+"id","").removeprefix("@+id/") for n in root.iter()}
                self.assertTrue(VIEW_IDS <= ids, (mode, ids))
                self.assertTrue(all(n.tag in {"LinearLayout","TextView"} for n in root.iter()))
                self.assertEqual(root.attrib[ANDROID+"id"],"@android:id/background")
        self.assertEqual(len({r.attrib[ANDROID+"resource"] for r in manifest.findall("application/receiver/meta-data")}),8)

    def test_match_and_quiz_have_a_short_layout_that_keeps_shared_view_ids(self):
        for mode in ("match","quiz"):
            large=ET.parse(ROOT / f"res/layout/widget_{mode}.xml").getroot()
            small=ET.parse(ROOT / f"res/layout/widget_{mode}_compact.xml").getroot()
            def controls(root):
                return next(n for n in root.iter() if n.get(ANDROID+"id")=="@+id/w_row")
            self.assertEqual(controls(large).get(ANDROID+"orientation"),"vertical")
            self.assertEqual(controls(small).get(ANDROID+"orientation"),"horizontal")
            self.assertEqual(len(controls(large)),len(controls(small)))

    def test_personalized_layouts_and_sizes_are_not_just_color_variants(self):
        layouts = {mode: ET.parse(ROOT / f"res/layout/widget_{mode}.xml").getroot()
                   for mode in PAIRS.values()}
        def get(root, name):
            return next(n for n in root.iter() if n.get(ANDROID+"id")=="@+id/"+name)
        def parent(root, name):
            node=get(root,name)
            return next(n for n in root.iter() if node in list(n))
        self.assertNotEqual(parent(layouts["daily"],"w_mark"),parent(layouts["daily"],"w_prompt"))
        self.assertEqual(parent(layouts["flash"],"w_prompt").get(ANDROID+"id"),"@+id/w_canvas")
        self.assertEqual(get(layouts["article"],"w_prompt").get(ANDROID+"gravity"),"center")
        self.assertEqual(get(layouts["spell"],"w_prompt").get(ANDROID+"fontFamily"),"monospace")
        spell=list(layouts["spell"])
        self.assertLess(spell.index(get(layouts["spell"],"w_detail")),spell.index(get(layouts["spell"],"w_prompt")))
        self.assertNotEqual(parent(layouts["match"],"w_row"),parent(layouts["match"],"w_prompt"))
        self.assertEqual(parent(layouts["quiz"],"w_meta"),parent(layouts["quiz"],"w_title"))
        self.assertEqual(parent(layouts["srs"],"w_meta").get(ANDROID+"id"),"@+id/w_rail")
        self.assertEqual(parent(layouts["builder"],"w_prompt").get(ANDROID+"id"),"@+id/w_canvas")
        self.assertEqual(len({node.attrib[ANDROID+"background"] for node in layouts.values()}),8)
        sizes={mode:ET.parse(ROOT / f"res/xml/widget_{mode}.xml").getroot().attrib for mode in PAIRS.values()}
        self.assertEqual(sizes["daily"][ANDROID+"targetCellWidth"],"3")
        self.assertEqual(sizes["spell"][ANDROID+"targetCellWidth"],"3")
        self.assertEqual(sizes["match"][ANDROID+"targetCellHeight"],"3")
        self.assertEqual(sizes["quiz"][ANDROID+"targetCellHeight"],"3")

    def test_every_widget_has_a_translucent_variant_in_both_themes(self):
        def luma(rgb):
            linear = [v/12.92 if v < 0.04045 else ((v+0.055)/1.055)**2.4 for v in rgb]
            return sum(c*w for c,w in zip(linear,(0.2126,0.7152,0.0722)))
        for mode in PAIRS.values():
            for theme in ("light","dark"):
                with self.subTest(mode=mode, theme=theme):
                    plain=ET.parse(ROOT / f"res/drawable/widget_{mode}_{theme}.xml").getroot()
                    glass=ET.parse(ROOT / f"res/drawable/widget_{mode}_{theme}_glass.xml").getroot()
                    self.assertEqual(plain.find("corners").attrib, glass.find("corners").attrib)
                    for stop in ("startColor","endColor"):
                        opaque=plain.find("gradient").attrib[ANDROID+stop]
                        code=glass.find("gradient").attrib[ANDROID+stop]
                        self.assertEqual(code[3:],opaque[1:])
                        alpha=int(code[1:3],16)/255
                        self.assertGreaterEqual(alpha,.80)
                        self.assertLess(alpha,.94)
                        back=0 if theme=="light" else 1
                        actual=[int(code[i:i+2],16)/255*alpha+back*(1-alpha) for i in (3,5,7)]
                        text=(.0588,.0902,.1647) if theme=="light" else (1,1,1)
                        vals=sorted([luma(actual),luma(text)])
                        self.assertGreater((vals[1]+.05)/(vals[0]+.05),4.5)

if __name__ == "__main__":
    unittest.main()

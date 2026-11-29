"""Ordinary TeX spacing must export; the Typst guard must still refuse code in maths."""
import pytest

from app.errors import ProblemError
from app.export import check_typst_source, export
from app.models import ExportDoc


@pytest.mark.parametrize("tex", [r"a\;b", r"a\!b", r"a\qquad b", r"a\,b", r"a\:b", r"a\quad b"])
@pytest.mark.parametrize("fmt", ["pdf", "docx"])
def test_spacing_commands_export(tex, fmt):
    doc = ExportDoc.model_validate({"title": "t", "lang": "en", "blocks": [{"k": "math", "tex": tex}]})
    assert export(doc, fmt).data


@pytest.mark.parametrize("src", ['$#h(read("x"))$', "$#h(2em + x)$", "$#hide[x]$", "$#h(2em)#x$", '$#read("x")$',
                                 "$##h(2em)h(2em)$", "$##h(2em)(read)$"])
def test_code_in_maths_is_still_refused(src):
    with pytest.raises(ProblemError):
        check_typst_source(src)

import io

import pandas as pd
import pytest


@pytest.fixture
def sample_excel_bytes() -> io.BytesIO:
    df = pd.DataFrame(
        {
            "StoreID": [1, 1, 2, 2, 3, 3],
            "TheYear": [2024, 2024, 2024, 2024, 2024, 2024],
            "TheMonth": [1, 2, 1, 2, 1, 2],
            "TopAnswers": [70, 72, 60, 65, 80, 82],
            "CustSutisfDailyQuant": [100, 100, 100, 100, 200, 200],
        }
    )
    buf = io.BytesIO()
    df.to_excel(buf, index=False)
    buf.seek(0)
    return buf

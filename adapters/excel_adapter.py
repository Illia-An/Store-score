from typing import BinaryIO

import pandas as pd


def read_store_excel(source: BinaryIO | str) -> pd.DataFrame:
    """Read and pivot raw store Excel data into the internal wide format."""
    df = pd.read_excel(source).sort_values(by=["TheYear", "TheMonth"])
    df.set_index(["StoreID", "TheYear", "TheMonth"], inplace=True)
    df = df.unstack(level=["TheYear", "TheMonth"])
    return df[df.index < 500]

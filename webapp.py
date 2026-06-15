import matplotlib.pyplot as plt
import pandas as pd
import seaborn as sns
import streamlit as st

from models.types import PlanningParams
from services.data_service import (
    build_reference_display,
    get_available_months,
    get_available_years,
    get_chain_score,
    get_reference_series,
    load_and_prepare,
)
from services.export_service import build_excel_bytes, format_projection_columns
from services.planning_service import run_planner

# Page configuration
st.set_page_config(
    page_title="Store Planning Web App",
    page_icon="📊",
    layout="wide",
    initial_sidebar_state="expanded"
)


def main():
    # Header with title and reset button
    header_col1, header_col2 = st.columns([4, 1])
    with header_col1:
        st.markdown('<h1 class="main-header">Store Planning Web Application</h1>', unsafe_allow_html=True)
    with header_col2:
        if st.button("🔄 Reset App", type="secondary", use_container_width=True, help="Clear all data and reset the application"):
            for key in list(st.session_state.keys()):
                del st.session_state[key]
            st.rerun()

    # Initialize session state
    if 'df' not in st.session_state:
        st.session_state.df = None
    if 'df_weights' not in st.session_state:
        st.session_state.df_weights = None
    if 'df_pct' not in st.session_state:
        st.session_state.df_pct = None
    if 'df_display' not in st.session_state:
        st.session_state.df_display = None
    if 'end_of_month_pct' not in st.session_state:
        st.session_state.end_of_month_pct = None

    col1, col2 = st.columns([1, 3], border=True)

    with col1:
        st.markdown('<h2 class="section-header">Data & Reference</h2>', unsafe_allow_html=True)

        uploaded_file = st.file_uploader("Load Excel File", type=['xlsx', 'xls'])

        if uploaded_file is not None:
            try:
                prepared = load_and_prepare(uploaded_file)
                st.session_state.df = prepared.df
                st.session_state.df_weights = prepared.df_weights
                st.session_state.df_pct = prepared.df_pct
                st.success("File loaded successfully!")
            except Exception as e:
                st.error(f"Failed to load file: {str(e)}")
                return

        if st.session_state.df_weights is not None:
            ref_cols = st.columns(2)
            with ref_cols[0]:
                years = get_available_years(st.session_state.df_weights)
                ref_year = st.selectbox("Select Reference Year:", years)
            with ref_cols[1]:
                months = get_available_months(st.session_state.df_weights, ref_year)
                ref_month = st.selectbox("Select Reference Month:", months)

            ref = (ref_year, ref_month)

            df_display = build_reference_display(
                st.session_state.df_weights, st.session_state.df_pct, ref
            )
            st.session_state.df_display = df_display

            with st.expander("Reference Weights & Scores"):
                st.dataframe(df_display.round(4), use_container_width=True)

            try:
                current_score = get_chain_score(st.session_state.df_pct, ref)
                st.metric("Current Weighted Average", f"{current_score:.2f}")
            except KeyError:
                st.warning("No data available for selected year/month")
                return

    with col2:
        st.markdown('<h2 class="section-header">Planner Input Parameters</h2>', unsafe_allow_html=True)

        param_cols = st.columns(7)
        with param_cols[0]:
            target_score = st.number_input(
                "Target Score:",
                min_value=0.0,
                max_value=100.0,
                value=75.0,
                step=0.1,
                help="The desired weighted average score for all stores at the end of the planning period."
            )
        with param_cols[1]:
            n_months = st.number_input(
                "Number of Months:",
                min_value=1,
                max_value=60,
                value=6,
                help="How many months to plan improvements for."
            )
        with param_cols[2]:
            max_monthly_improve = st.number_input(
                "Max Monthly Improve:",
                min_value=0.1,
                max_value=20.0,
                value=4.0,
                step=0.1,
                help="Maximum allowed increase in score per month for any store."
            )
        with param_cols[3]:
            priority_power = st.number_input(
                "Priority Power:",
                min_value=0.1,
                max_value=5.0,
                value=1.0,
                step=0.1,
                help="Controls how much more priority is given to low-performing stores."
            )
        with param_cols[4]:
            trajectory = st.selectbox(
                "Trajectory Mode:",
                ["uniform", "front_loaded", "accelerated"],
                help="Defines how improvements are distributed over time."
            )
        with param_cols[5]:
            power = st.number_input(
                "Trajectory Power:",
                min_value=0.1,
                max_value=5.0,
                value=2.0,
                step=0.1,
                help="Adjusts the steepness of the chosen trajectory curve."
            )

        with param_cols[6]:
            growth_factor = st.number_input(
                "Growth Factor:",
                min_value=0.0,
                max_value=1.0,
                value=0.5,
                step=0.1,
                help="Controls how much stores above target score can grow toward 100%."
            )

        run_planner_cols = st.columns([1, 1, 4])
        with run_planner_cols[0]:
            if st.button("🚀 Run Planner", type="primary", use_container_width=True):
                if st.session_state.df_weights is None or st.session_state.df_pct is None:
                    st.error("Please load data first!")
                    return

                ref = (ref_year, ref_month)
                weights, pct = get_reference_series(
                    st.session_state.df_weights, st.session_state.df_pct, ref
                )

                params = PlanningParams(
                    target_score=target_score,
                    n_months=n_months,
                    max_monthly_improve=max_monthly_improve,
                    priority_power=priority_power,
                    trajectory=trajectory,
                    power=power,
                    growth_factor=growth_factor,
                )
                results = run_planner(weights, pct, params)

                st.session_state.end_of_month_pct = results["end_of_month_pct"]
                st.session_state.planner_results = results
                st.session_state.target_score = target_score

                st.success("Planner completed successfully!")

        with run_planner_cols[2]:
            if hasattr(st.session_state, 'planner_results') and st.session_state.planner_results:
                results = st.session_state.planner_results

                st.markdown(f'<h3 class="section-header">Planner Results {ref_month}/{ref_year}</h3>', unsafe_allow_html=True)

                res_col1, res_col2, res_col3 = st.columns(3)

                with res_col1:
                    st.metric("Current Weighted Average", f"{results['current_chain']:.1f}")
                    st.metric("Target Weighted Average", f"{target_score:.1f}")

                with res_col2:
                    st.metric("Required Weighted Increase", f"{results['required_weighted']:.1f}")
                    st.metric("Achievable Weighted Increase", f"{results['achievable_weighted']:.1f}")

                with res_col3:
                    st.metric("Final Weighted Average", f"{results['final_weighted']:.1f}")
                    st.metric("Feasible", "✅ Yes" if results['feasible'] else "❌ No")

        if hasattr(st.session_state, 'end_of_month_pct') and st.session_state.end_of_month_pct is not None:
            st.markdown('<h3 class="section-header">Store Performance Visualization</h3>', unsafe_allow_html=True)

            stores_col, heatmap_col = st.columns([1, 5])
            with stores_col:
                stores = df_display.index.tolist()
                selected_stores = st.multiselect(
                    "Select Stores:",
                    stores,
                    default=stores[:5] if len(stores) >= 5 else stores
                )

                if not selected_stores:
                    st.error("Please select at least one store!")
                    return

            with heatmap_col:
                ref = (ref_year, ref_month)
                end_of_month_pct = format_projection_columns(
                    st.session_state.end_of_month_pct, ref
                )

                fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(12, 8), height_ratios=[6, 1], sharex=True)
                fig.subplots_adjust(hspace=0.3)

                heatmap = sns.heatmap(
                    end_of_month_pct.loc[selected_stores],
                    annot=True,
                    fmt='.1f',
                    ax=ax1,
                    cmap="YlGnBu"
                )
                heatmap.collections[0].colorbar.set_label("Performance %")
                ax1.set_title("Store Performance Over Time")
                ax1.set_xticklabels([])
                ax1.set_xticks([])

                weights, _ = get_reference_series(
                    st.session_state.df_weights, st.session_state.df_pct, ref
                )
                chain_data = end_of_month_pct.mul(weights, axis=0).sum()
                chain_df = pd.DataFrame([chain_data], index=['Chain'])

                chain_heatmap = sns.heatmap(
                    chain_df,
                    annot=True,
                    fmt='.1f',
                    ax=ax2,
                    cmap="YlGnBu"
                )
                chain_heatmap.collections[0].colorbar.ax.set_visible(False)
                ax2.set_title("Chain Weighted Average")
                ax2.tick_params(axis='x', rotation=45, labelsize=8)

                plt.tight_layout()
                st.pyplot(fig)

            with run_planner_cols[0]:
                excel_bytes = build_excel_bytes(
                    end_of_month_pct,
                    st.session_state.planner_results,
                    target_score,
                )

                st.download_button(
                    label="📊 Export to Excel",
                    data=excel_bytes,
                    file_name=f"store_planning_results_{ref_year}_{ref_month}.xlsx",
                    mime="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    key="excel_export"
                )


if __name__ == "__main__":
    main()

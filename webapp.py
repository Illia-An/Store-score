import streamlit as st
import pandas as pd
import matplotlib.pyplot as plt
import seaborn as sns
from strategy1beta import StorePlanner
from helper_functions import add_months
import io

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
            # Clear all session state variables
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
    
    # Create two columns for the main layout
    col1, col2 = st.columns([1, 3], border=True)
    
    with col1:
        st.markdown('<h2 class="section-header">Data & Reference</h2>', unsafe_allow_html=True)
        
        # File upload
        uploaded_file = st.file_uploader("Load Excel File", type=['xlsx', 'xls'])
        
        if uploaded_file is not None:
            try:
                # Load and process the file
                df = pd.read_excel(uploaded_file).sort_values(by=["TheYear", "TheMonth"])
                df.set_index(["StoreID", "TheYear", "TheMonth"], inplace=True)
                df = df.unstack(level=["TheYear", "TheMonth"])
                df = df[df.index < 500]  # filter (exclude chain row for now)
                
                # Compute top answers, n answers, weights, and pct
                df_top_answers = df["TopAnswers"].copy()
                df_top_answers.loc["chain", :] = df_top_answers.sum()
                
                df_n_answers = df["CustSutisfDailyQuant"].copy()
                df_n_answers.loc["chain", :] = df_n_answers.sum()
                
                st.session_state.df_weights = df_n_answers / df_n_answers.loc["chain", :]
                st.session_state.df_pct = 100 * df_top_answers / df_n_answers
                st.session_state.df = df
                
                st.success("File loaded successfully!")
                
            except Exception as e:
                st.error(f"Failed to load file: {str(e)}")
                return
        
        # Reference year/month selection
        if st.session_state.df_weights is not None:
            ref_cols = st.columns(2)
            with ref_cols[0]:
                years = sorted(set(st.session_state.df_weights.columns.get_level_values("TheYear")))
                ref_year = st.selectbox("Select Reference Year:", years)
            with ref_cols[1]:
                months = sorted(set(st.session_state.df_weights[ref_year].columns.get_level_values("TheMonth")))
                ref_month = st.selectbox("Select Reference Month:", months)
                
            ref = (ref_year, ref_month)
        
            # Build df_display for reference table
            df_weights_ref = st.session_state.df_weights.loc[:, ref].iloc[:-1]  # drop 'chain'
            df_pct_ref = st.session_state.df_pct.loc[:, ref].iloc[:-1]
            df_display = pd.concat(
                [df_weights_ref, df_pct_ref], axis=1, keys=["weights", "top_scores_pct"]
            )
            st.session_state.df_display = df_display
            
            # Display reference tabl            
            with st.expander("Reference Weights & Scores"):
                st.dataframe(df_display.round(4), use_container_width=True)

            # Current weighted average
            try:
                current_score = st.session_state.df_pct.loc["chain", ref].round(2)
                st.metric("Current Weighted Average", f"{current_score:.2f}")
            except KeyError:
                st.warning("No data available for selected year/month")
                return
    
    with col2:
        st.markdown('<h2 class="section-header">Planner Input Parameters</h2>', unsafe_allow_html=True)
        
        # Create parameter inputs in a grid layout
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
            # Run planner button
            if st.button("🚀 Run Planner", type="primary", use_container_width=True):
                if st.session_state.df_weights is None or st.session_state.df_pct is None:
                    st.error("Please load data first!")
                    return
    
                
                # Get reference data
                ref = (ref_year, ref_month)
                weights = st.session_state.df_weights.loc[:, ref].iloc[:-1]  # drop 'chain'
                pct = st.session_state.df_pct.loc[:, ref].iloc[:-1]
                
                # Create and run the planner
                planner = StorePlanner(
                    weights=weights,
                    pct=pct,
                    target_score=target_score,
                    N_months=n_months,
                    max_monthly_improve=max_monthly_improve,
                    priority_power=priority_power,
                    trajectory=trajectory,
                    power=power,
                    growth_factor=growth_factor
                )
                results = planner.plan()
                
                # Store results in session state
                st.session_state.end_of_month_pct = results["end_of_month_pct"]
                st.session_state.planner_results = results
                
                st.success("Planner completed successfully!")
        
        with run_planner_cols[2]:
            # Display results if available
            if hasattr(st.session_state, 'planner_results') and st.session_state.planner_results:
                results = st.session_state.planner_results
                
                st.markdown(f'<h3 class="section-header">Planner Results {ref_month}/{ref_year}</h3>', unsafe_allow_html=True)
                
                # Results in columns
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
            
        # Visualization
        if hasattr(st.session_state, 'end_of_month_pct') and st.session_state.end_of_month_pct is not None:
            st.markdown('<h3 class="section-header">Store Performance Visualization</h3>', unsafe_allow_html=True)

            stores_col, heatmap_col = st.columns([1, 5])
            with stores_col:
                # Store selection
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
                # Get reference data for visualization
                ref = (ref_year, ref_month)
                
                # Rename columns for better display
                end_of_month_pct = st.session_state.end_of_month_pct.rename(
                    columns={i: add_months(ref[0], ref[1], i) for i in st.session_state.end_of_month_pct.columns}
                ).round(1)
                
                # Create the main heatmap for selected stores
                fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(12, 8), height_ratios=[6, 1], sharex=True)
                fig.subplots_adjust(hspace=0.3)
                
                # Main heatmap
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
                
                # Chain weighted averages heatmap
                weights = st.session_state.df_weights.loc[:, ref].iloc[:-1]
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
                # Export button - directly downloads the Excel file
                # Create Excel file in memory
                output = io.BytesIO()
                with pd.ExcelWriter(output, engine='openpyxl') as writer:
                    end_of_month_pct.to_excel(writer, sheet_name='Store_Performance')
                    if hasattr(st.session_state, 'planner_results'):
                        # Add results summary
                        results_df = pd.DataFrame({
                            'Metric': ['Current Weighted Average', 'Target Weighted Average', 
                                    'Required Weighted Increase', 'Achievable Weighted Increase',
                                    'Feasible', 'Final Weighted Average'],
                            'Value': [results['current_chain'], target_score, 
                                    results['required_weighted'], results['achievable_weighted'],
                                    results['feasible'], results['final_weighted']]
                        })
                        results_df.to_excel(writer, sheet_name='Results_Summary', index=False)
                
                output.seek(0) 
                
                # Use st.download_button to directly trigger download
                st.download_button(
                    label="📊 Export to Excel",
                    data=output.getvalue(),
                    file_name=f"store_planning_results_{ref_year}_{ref_month}.xlsx",
                    mime="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    key="excel_export"  # Unique key to avoid conflicts
                )

if __name__ == "__main__":
    main()

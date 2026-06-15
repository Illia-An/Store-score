import sys
import pandas as pd
from PyQt6.QtWidgets import (
    QApplication, QMainWindow, QWidget, QHBoxLayout, QVBoxLayout,
    QPushButton, QLabel, QFileDialog, QComboBox, QTableWidget, QTableWidgetItem, QLineEdit, QDoubleSpinBox, QSpinBox, QTextEdit, QListWidget, QSizePolicy,
    QMessageBox,
)
from PyQt6.QtCore import Qt
import matplotlib.pyplot as plt
from matplotlib.backends.backend_qt5agg import FigureCanvasQTAgg as FigureCanvas
import seaborn as sns

# from strategy1 import StorePlanner
from strategy1beta import StorePlanner
from helper_functions import add_months


class StorePlanningApp(QMainWindow):
    def __init__(self):
        super().__init__()
        self.setWindowTitle("Store Planning GUI")
        self.setGeometry(100, 100, 1200, 700)

        # Data placeholders
        self.df = None
        self.df_weights = None
        self.df_pct = None
        self.df_display = None

        # Main layout
        main_widget = QWidget()
        main_layout = QHBoxLayout(main_widget)

        # ---------------- Left Panel ----------------
        self.left_panel = QVBoxLayout()

        # Load file button
        self.load_button = QPushButton("Load Excel File")
        self.load_button.clicked.connect(self.load_file)
        self.left_panel.addWidget(self.load_button)

        # Reference year/month selection
        self.year_combo = QComboBox()
        self.month_combo = QComboBox()
        self.year_combo.currentIndexChanged.connect(self.update_reference_table)
        self.month_combo.currentIndexChanged.connect(self.update_reference_table)

        # Vertical layouts for label + combo
        year_box = QVBoxLayout()
        year_box.addWidget(QLabel("Select Reference Year:"))
        year_box.addWidget(self.year_combo)

        month_box = QVBoxLayout()
        month_box.addWidget(QLabel("Select Reference Month:"))
        month_box.addWidget(self.month_combo)

        # Horizontal row of year/month
        ref_params_row = QHBoxLayout()
        ref_params_row.addLayout(year_box)
        ref_params_row.addSpacing(20)
        ref_params_row.addLayout(month_box)

        self.left_panel.addLayout(ref_params_row)

        # Reference table
        self.ref_table = QTableWidget()
        self.left_panel.addWidget(QLabel("Reference Weights & Scores:"))
        self.left_panel.addWidget(self.ref_table)

        # Current weighted average label
        self.current_avg_label = QLabel("Current Weighted Average: N/A")
        self.left_panel.addWidget(self.current_avg_label)

        # ---------------- Right Panel ----------------
        self.right_panel = QVBoxLayout()

        # Title
        self.right_panel.addWidget(QLabel("Planner Input Parameters"))

        # --- Parameters Row ---
        params_row = QHBoxLayout()

        # Target score
        target_box = QVBoxLayout()
        self.target_score_input = QLineEdit()
        self.target_score_input.setFixedWidth(100)
        self.target_score_input.setPlaceholderText("Enter target score (e.g., 85.0)")
        self.target_score_input.setToolTip(
            "The desired weighted average score for all stores at the end of the planning period.\n"
            "Example: 85.0"
        )
        target_box.addWidget(QLabel("Target Score:"))
        target_box.addWidget(self.target_score_input)
        params_row.addLayout(target_box)

        # Number of months
        months_box = QVBoxLayout()
        self.n_months_input = QSpinBox()
        self.n_months_input.setRange(1, 60)
        self.n_months_input.setValue(6)
        self.n_months_input.setToolTip(
            "How many months to plan improvements for.\n"
            "Example: 6 months"
        )
        months_box.addWidget(QLabel("Number of Months:"))
        months_box.addWidget(self.n_months_input)
        params_row.addLayout(months_box)

        # Max monthly improvement
        max_box = QVBoxLayout()
        self.max_monthly_input = QDoubleSpinBox()
        self.max_monthly_input.setRange(0.1, 20.0)
        self.max_monthly_input.setValue(4.0)
        self.max_monthly_input.setSingleStep(0.1)
        self.max_monthly_input.setToolTip(
            "Maximum allowed increase in score per month for any store.\n"
            "Prevents unrealistic growth assumptions."
        )
        max_box.addWidget(QLabel("Max Monthly Improvement:"))
        max_box.addWidget(self.max_monthly_input)
        params_row.addLayout(max_box)

        # Priority power
        power_box = QVBoxLayout()
        self.priority_power_input = QDoubleSpinBox()
        self.priority_power_input.setRange(0.1, 5.0)
        self.priority_power_input.setValue(1.0)
        self.priority_power_input.setSingleStep(0.1)
        self.priority_power_input.setToolTip(
            "Controls how much more priority is given to low-performing stores.\n"
            "Higher values give disproportionately more weight to weaker stores."
        )
        power_box.addWidget(QLabel("Priority Power:"))
        power_box.addWidget(self.priority_power_input)
        params_row.addLayout(power_box)

        # Trajectory mode
        traj_box = QVBoxLayout()
        self.trajectory_combo = QComboBox()
        self.trajectory_combo.addItems(["uniform", "front_loaded", "accelerated"])
        self.trajectory_combo.setToolTip(
            "Defines how improvements are distributed over time:\n"
            "- uniform: equal growth every month\n"
            "- front_loaded: larger improvements in earlier months\n"
            "- accelerated: larger improvements in later months"
        )
        traj_box.addWidget(QLabel("Trajectory Mode:"))
        traj_box.addWidget(self.trajectory_combo)
        params_row.addLayout(traj_box)

        # Trajectory power
        traj_power_box = QVBoxLayout()
        self.power_input = QDoubleSpinBox()
        self.power_input.setRange(0.1, 5.0)
        self.power_input.setValue(2.0)
        self.power_input.setSingleStep(0.1)
        self.power_input.setToolTip(
            "Adjusts the steepness of the chosen trajectory curve.\n"
            "Higher values exaggerate the effect of the selected mode."
        )
        traj_power_box.addWidget(QLabel("Trajectory Power:"))
        traj_power_box.addWidget(self.power_input)
        params_row.addLayout(traj_power_box)

        # Growth factor
        growth_box = QVBoxLayout()
        self.growth_factor_input = QDoubleSpinBox()
        self.growth_factor_input.setRange(0.0, 1.0)
        self.growth_factor_input.setValue(0.5)
        self.growth_factor_input.setSingleStep(0.1)
        self.growth_factor_input.setToolTip(
            "Controls how much stores above target score can grow toward 100%.\n"
            "0.0 = no growth, 1.0 = full growth to 100%"
        )
        growth_box.addWidget(QLabel("Growth Factor:"))
        growth_box.addWidget(self.growth_factor_input)
        params_row.addLayout(growth_box)

        # Add parameters row
        self.right_panel.addLayout(params_row)


        # --- Create horizontal layout for buttons + output window ---
        buttons_output_layout = QHBoxLayout()
        
        # Left side: buttons in vertical layout
        buttons_layout = QVBoxLayout()
        
        # Run Planner Button
        self.run_button = QPushButton("Run Planner")
        self.run_button.setFixedWidth(150)
        self.run_button.clicked.connect(self.run_planner)
        buttons_layout.addWidget(self.run_button)
        
        # Export to Excel Button (under Run Planner button)
        self.export_button = QPushButton("Export to Excel")
        self.export_button.setFixedWidth(150)
        self.export_button.clicked.connect(self.export_to_excel)
        buttons_layout.addWidget(self.export_button)
        
        buttons_layout.addStretch()  # push buttons to top
        
        # Right side: output window
        self.output_window = QTextEdit()
        self.output_window.setReadOnly(True)
        self.output_window.setFixedHeight(170)
        
        # Add both to horizontal layout
        buttons_output_layout.addLayout(buttons_layout)
        buttons_output_layout.addWidget(self.output_window)
        
        # Add the combined layout to right panel
        self.right_panel.addLayout(buttons_output_layout)

        # --- Multi-selection box for stores (empty for now) ---
        self.store_select = QListWidget()
        self.store_select.setFixedWidth(70)  # make it wider
        self.store_select.setSelectionMode(QListWidget.SelectionMode.MultiSelection)
        self.store_select.setFixedHeight(370)  # taller if you want

        # Create a vertical layout for the label + store selector
        store_layout = QVBoxLayout()
        store_label = QLabel("Select Stores:")
        store_layout.addWidget(store_label)
        store_layout.addWidget(self.store_select)

        # --- Heatmap visualization canvas ---
        self.heatmap_fig, (self.heatmap_ax, self.chain_ax) = plt.subplots(2, 1, figsize=(6, 4), height_ratios=[6, 1], sharex=True)
        self.heatmap_fig.subplots_adjust(hspace=0.3)
        self.heatmap_canvas = FigureCanvas(self.heatmap_fig)
        self.heatmap_canvas.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Expanding)

        # Wrap selector + heatmap in a horizontal layout
        selector_plot_layout = QHBoxLayout()
        selector_plot_layout.addLayout(store_layout)           # left: label + selector
        # selector_plot_layout.addWidget(QLabel("Sneak Peak:"))
        selector_plot_layout.addWidget(self.heatmap_canvas)    # right: heatmap
        

        # Add the horizontal layout to the right panel
        self.right_panel.addLayout(selector_plot_layout)

        # Stretch for remaining space
        self.right_panel.addStretch()


        # ---------------- Add panels to main layout ----------------
        main_layout.addLayout(self.left_panel, 1)
        main_layout.addLayout(self.right_panel, 4)

        self.setCentralWidget(main_widget)


    def load_file(self):
        """Load Excel file and preprocess data."""
        file_path, _ = QFileDialog.getOpenFileName(
            self, "Open Excel File", "", "Excel Files (*.xlsx *.xls)"
        )
        if not file_path:
            return

        try:
            # Load file and pivot
            df = pd.read_excel(file_path).sort_values(by=["TheYear", "TheMonth"])
            df.set_index(["StoreID", "TheYear", "TheMonth"], inplace=True)
            df = df.unstack(level=["TheYear", "TheMonth"])
            df = df[df.index < 500]  # filter (exclude chain row for now)

            # Compute top answers, n answers, weights, and pct
            df_top_answers = df["TopAnswers"].copy()
            df_top_answers.loc["chain", :] = df_top_answers.sum()

            df_n_answers = df["CustSutisfDailyQuant"].copy()
            df_n_answers.loc["chain", :] = df_n_answers.sum()

            self.df_weights = df_n_answers / df_n_answers.loc["chain", :]
            self.df_pct = 100 * df_top_answers / df_n_answers

            self.df = df  # keep original

            # Populate year/month combos dynamically from columns
            years = sorted(set(self.df_weights.columns.get_level_values("TheYear")))
            months = sorted(set(self.df_weights.columns.get_level_values("TheMonth")))

            self.year_combo.clear()
            self.month_combo.clear()
            self.year_combo.addItems([str(y) for y in years])
            self.month_combo.addItems([str(m) for m in months])

            # Trigger initial update of reference table
            self.update_reference_table()

        except Exception as e:
            QMessageBox.critical(self, "Error", f"Failed to load file:\n{str(e)}")


    def update_reference_table(self):
        """Update the reference weights & scores table and store selection based on year/month selection."""
        if (
            self.df_weights is None
            or self.df_pct is None
            or self.year_combo.currentText() == ""
            or self.month_combo.currentText() == ""
        ):
            return

        year = int(self.year_combo.currentText())
        month = int(self.month_combo.currentText())
        ref = (year, month)

        # Current weighted average (chain level)
        try:
            current_score = self.df_pct.loc["chain", ref].round(2)
            self.current_avg_label.setText(f"Current Weighted Average: {current_score}")
        except KeyError:
            self.current_avg_label.setText("Current Weighted Average: N/A")
            return

        # Build df_display for reference table
        df_weights_ref = self.df_weights.loc[:, ref].iloc[:-1]  # drop 'chain'
        df_pct_ref = self.df_pct.loc[:, ref].iloc[:-1]
        df_display = pd.concat(
            [df_weights_ref, df_pct_ref], axis=1, keys=["weights", "top_scores_pct"]
        )
        self.df_display = df_display

        # Fill QTableWidget
        self.ref_table.setRowCount(len(df_display))
        self.ref_table.setColumnCount(len(df_display.columns))
        self.ref_table.setHorizontalHeaderLabels(df_display.columns.tolist())
        for i, (idx, row) in enumerate(df_display.iterrows()):
            for j, val in enumerate(row):
                item = QTableWidgetItem(f"{val:.4f}" if j == 0 else f"{val:.2f}")
                item.setTextAlignment(Qt.AlignmentFlag.AlignCenter)
                self.ref_table.setItem(i, j, item)
            self.ref_table.setVerticalHeaderItem(i, QTableWidgetItem(str(idx)))

        # --- Populate store selection box dynamically ---
        self.store_select.clear()
        for store in df_display.index:
            self.store_select.addItem(str(store))
        # Select first 5 stores by default
        for i in range(min(5, len(df_display.index))):
            self.store_select.item(i).setSelected(True)


    def run_planner(self):
        if self.df_weights is None or self.df_pct is None:
            print("No data loaded!")
            return

        # Get selected year/month
        year = int(self.year_combo.currentText())
        month = int(self.month_combo.currentText())
        ref = (year, month)

        # Extract weights and pct for that reference
        weights = self.df_weights.loc[:, ref].iloc[:-1]  # drop 'chain'
        pct = self.df_pct.loc[:, ref].iloc[:-1]

        # Read input parameters
        target_score = float(self.target_score_input.text())
        N_months = self.n_months_input.value()
        max_monthly_improve = self.max_monthly_input.value()
        priority_power = self.priority_power_input.value()
        trajectory = self.trajectory_combo.currentText()
        power = self.power_input.value()
        growth_factor = self.growth_factor_input.value()

        # Create and run the planner
        planner = StorePlanner(
            weights=weights,
            pct=pct,
            target_score=target_score,
            N_months=N_months,
            max_monthly_improve=max_monthly_improve,
            priority_power=priority_power,
            trajectory=trajectory,
            power=power,
            growth_factor=growth_factor
        )
        results = planner.plan()

        # Format nicely
        text = (
            f"- Current weighted average: {round(results['current_chain'], 1)}\n"
            f"- Target weighted average: {round(target_score, 1)}\n"
            f"- Required weighted increase: {round(results['required_weighted'], 1)}\n"
            f"- Achievable weighted increase (given capacity): {round(results['achievable_weighted'], 1)}\n"
            f"- Feasible to reach target under constraints?:\n    For: Number of months: {N_months}, Max monthly improvement: {max_monthly_improve}, Priority power: {priority_power}, Trajectory mode: {trajectory}, Trajectory power: {power}, Growth factor: {growth_factor}\n    Answer: {results['feasible']}\n"
            f"- Final weighted average after schedule: {round(results['final_weighted'], 1)}\n"
        )

        self.output_window.clear()          # clear old results
        self.output_window.append(text)     # show new results

        # Get selected stores
        selected_stores = [int(item.text()) for item in self.store_select.selectedItems()]

        # --- Rebuild the figure on the SAME figure the canvas holds ---
        self.heatmap_fig.clear()  # clear the existing figure (keeps the same Figure object)
        self.heatmap_ax, self.chain_ax = self.heatmap_fig.subplots(
            2, 1, height_ratios=[6, 1], sharex=True
        )
        self.heatmap_fig.subplots_adjust(hspace=0.3)

        self.end_of_month_pct = results["end_of_month_pct"].rename(columns={i: add_months(ref[0], ref[1], i) for i in results["end_of_month_pct"].columns}).round(1)

        # Create the main heatmap for selected stores
        heatmap = sns.heatmap(
            self.end_of_month_pct.loc[selected_stores],
            annot=True,
            fmt='.1f',
            ax=self.heatmap_ax,
            cmap="YlGnBu"
        )
        heatmap.collections[0].colorbar.set_label("Performance %")
        
        # Hide X-axis labels and ticks on the top subplot
        self.heatmap_ax.set_xticklabels([])
        self.heatmap_ax.set_xticks([])

        # Create the chain weighted averages heatmap
        weights = self.df_weights.loc[:, ref].iloc[:-1]
        chain_data = self.end_of_month_pct.mul(weights, axis=0).sum()
        chain_df = pd.DataFrame([chain_data], index=['Chain'])
        
        chain_heatmap = sns.heatmap(
            chain_df,
            annot=True,
            fmt='.1f',
            ax=self.chain_ax,
            cmap="YlGnBu"
        )
        chain_heatmap.collections[0].colorbar.ax.set_visible(False)
        plt.setp(self.chain_ax.get_xticklabels(), rotation=45)

        self.heatmap_fig.suptitle("Store Performance Over Time")
        
        # Ensure bottom subplot has enough space for labels and show X-axis
        self.chain_ax.tick_params(axis='x', rotation=45, labelsize=8)
        
        # Adjust layout to prevent label cutoff
        self.heatmap_fig.subplots_adjust(bottom=0.2)
        self.heatmap_canvas.draw()


    def export_to_excel(self):
        if not hasattr(self, "end_of_month_pct") or self.end_of_month_pct is None:
            QMessageBox.warning(self, "No Data", "Run the planner first before exporting.")
            return

        # Ask for file location
        file_path, _ = QFileDialog.getSaveFileName(
            self, "Save Excel File", "", "Excel Files (*.xlsx *.xls)"
        )
        if not file_path:
            return

        try:
            # Get the end_of_month_pct from last run
            self.end_of_month_pct.to_excel(file_path)
            QMessageBox.information(self, "Success", f"Data exported to {file_path}")
        except Exception as e:
            QMessageBox.critical(self, "Error", f"Failed to export file:\n{str(e)}")



if __name__ == "__main__":
    app = QApplication(sys.argv)
    window = StorePlanningApp()
    window.show()
    sys.exit(app.exec())

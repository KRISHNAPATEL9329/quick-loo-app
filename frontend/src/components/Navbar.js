import React from 'react';

export default function Navbar() {
    return (
        <nav style={{ padding: '1rem', background: '#007bff', color: '#fff', textAlign: 'center', boxShadow: '0 2px 4px rgba(0,0,0,0.1)' }}>
            <h2>🚽 Quick-Loo</h2>
            <p style={{ margin: '5px 0 0 0', fontSize: '14px' }}>Find clean & accessible restrooms near you instantly!</p>
        </nav>
    );
}
